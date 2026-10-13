from __future__ import annotations

import hashlib
import io
import json
import os
import sqlite3
from datetime import date, datetime
from pathlib import Path
from typing import Any

import pandas as pd
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import HTMLResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles


APP_DIR = Path(__file__).resolve().parent
DATA_DIR = Path(os.getenv("DEVICES_DATA_DIR", APP_DIR / "data"))
DATA_DIR.mkdir(parents=True, exist_ok=True)
DB_PATH = DATA_DIR / "devices_projects.db"
MAX_UPLOAD_BYTES = 15 * 1024 * 1024

app = FastAPI(title="Devices Móveis | Gestão Executiva", version="0.1.0")
app.mount("/static", StaticFiles(directory=APP_DIR / "static"), name="static")


# Names below mirror the standard Planner Excel export. Mapping is deliberately
# explicit so that unexpected workbook changes can be reported rather than guessed.
COLUMN_MAP = {
    "Identificação da tarefa": "source_id",
    "Nome da tarefa": "title",
    "Categoria": "bucket",
    "Meta": "goal",
    "Status": "status",
    "Prioridade": "priority",
    "Atribuído a": "assignee",
    "Criado por": "created_by",
    "Criado em": "created_at",
    "Data de conclusão": "due_date",
    "Data de início": "start_date",
    "É Recorrente": "is_recurring",
    "Atrasados": "source_overdue",
    "Concluído em": "completed_at",
    "Concluída por": "completed_by",
    "Descrição fictícia para ambiente de testes e homologação.": "description",
    "Rótulos": "labels",
    "Notas": "notes",
}

def connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_db() -> None:
    with connect() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS tasks (
                task_id TEXT PRIMARY KEY,
                source_id TEXT,
                title TEXT NOT NULL,
                bucket TEXT,
                goal TEXT,
                status TEXT,
                priority TEXT,
                assignee TEXT,
                created_by TEXT,
                created_at TEXT,
                due_date TEXT,
                start_date TEXT,
                is_recurring TEXT,
                source_overdue TEXT,
                completed_at TEXT,
                completed_by TEXT,
                description TEXT,
                labels TEXT,
                notes TEXT,
                imported_at TEXT NOT NULL,
                snapshot_date TEXT NOT NULL
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS snapshots (
                snapshot_id INTEGER PRIMARY KEY AUTOINCREMENT,
                snapshot_date TEXT NOT NULL,
                task_id TEXT NOT NULL,
                title TEXT NOT NULL,
                status TEXT,
                priority TEXT,
                assignee TEXT,
                due_date TEXT,
                bucket TEXT,
                is_overdue INTEGER NOT NULL,
                completed INTEGER NOT NULL
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS imports (
                import_id INTEGER PRIMARY KEY AUTOINCREMENT,
                filename TEXT NOT NULL,
                imported_at TEXT NOT NULL,
                rows_read INTEGER NOT NULL,
                rows_loaded INTEGER NOT NULL,
                warnings TEXT NOT NULL
            )
        """)
        count = conn.execute("SELECT COUNT(*) FROM tasks").fetchone()[0]
        if count == 0:
            seed_demo_data(conn)

def seed_demo_data(conn: sqlite3.Connection) -> None:
    """Synthetic demo data; no confidential user data is bundled."""
    today = date.today()
    demo = [
        ("DM-001", "Validar versão de software — dispositivo A", "Em andamento", "Alta", "Pessoa A", "Homologação", 3),
        ("DM-002", "Executar testes de conectividade 5G", "Não iniciado", "Média", "Pessoa B", "Testes", 7),
        ("DM-003", "Revisar documentação técnica do fabricante", "Concluído", "Baixa", "Pessoa C", "Documentação", -5),
        ("DM-004", "Analisar falha de registro na rede", "Em andamento", "Alta", "Pessoa A", "Análise", -2),
        ("DM-005", "Preparar relatório de homologação", "Não iniciado", "Média", "Pessoa D", "Documentação", 12),
        ("DM-006", "Validar correção de segurança", "Bloqueado", "Urgente", "Pessoa B", "Homologação", -1),
        ("DM-007", "Atualizar matriz de compatibilidade", "Em andamento", "Média", "Pessoa C", "Documentação", 4),
        ("DM-008", "Consolidar evidências de testes", "Concluído", "Baixa", "Pessoa D", "Testes", -8),
        ("DM-009", "Investigar comportamento em dual-SIM", "Em andamento", "Alta", "Pessoa A", "Análise", 1),
        ("DM-010", "Planejar ciclo de validação do próximo mês", "Não iniciado", "Média", "Pessoa B", "Planejamento", 15),
    ]
    now = datetime.now().isoformat(timespec="seconds")
    for sid, title, status, priority, assignee, bucket, offset in demo:
        due = (today.fromordinal(today.toordinal() + offset)).isoformat()
        completed = (today.fromordinal(today.toordinal() + offset + 2)).isoformat() if status == "Concluído" else None
        values = {
            "task_id": sid, "source_id": sid, "title": title, "bucket": bucket, "goal": "",
            "status": status, "priority": priority, "assignee": assignee, "created_by": "Equipe Devices",
            "created_at": today.isoformat(), "due_date": due, "start_date": today.isoformat(),
            "is_recurring": "Não", "source_overdue": "", "completed_at": completed, "completed_by": assignee if completed else "",
            "description": "", "labels": "", "notes": "", "imported_at": now, "snapshot_date": today.isoformat()
        }
        save_task(conn, values)
    create_snapshot(conn, today.isoformat())
    conn.execute(
        "INSERT INTO imports(filename, imported_at, rows_read, rows_loaded, warnings) VALUES(?,?,?,?,?)",
        ("dados_demo_sinteticos.xlsx (dados de demonstração)", now, len(demo), len(demo),
         json.dumps(["A base inicial contém somente dados fictícios para demonstrar o piloto."]))
    )

def clean(value: Any) -> str:
    if value is None or (isinstance(value, float) and pd.isna(value)) or pd.isna(value):
        return ""
    if isinstance(value, (pd.Timestamp, datetime, date)):
        return value.isoformat()[:10]
    return str(value).strip()

def parse_date(value: Any) -> str:
    raw = clean(value)
    if not raw:
        return ""
    try:
        # ISO dates are common in Planner exports; parse them without day-first ambiguity.
        if len(raw) >= 10 and raw[4:5] == "-" and raw[7:8] == "-":
            return date.fromisoformat(raw[:10]).isoformat()
        return pd.to_datetime(raw, dayfirst=True, errors="raise").date().isoformat()
    except Exception:
        return raw[:10] if len(raw) >= 10 else ""

def normalize_status(value: str) -> str:
    s = (value or "").strip().casefold()
    if any(x in s for x in ("conclu", "completed", "done")):
        return "Concluído"
    if any(x in s for x in ("bloque", "imped", "blocked")):
        return "Bloqueado"
    if any(x in s for x in ("andamento", "progress", "in progress")):
        return "Em andamento"
    if any(x in s for x in ("não iniciado", "nao iniciado", "not started", "novo")):
        return "Não iniciado"
    return value.strip() if value else "Não definido"

def is_completed(status: str, completed_at: str = "") -> bool:
    return normalize_status(status) == "Concluído" or bool(completed_at)

def is_overdue(status: str, due_date: str, completed_at: str = "", ref_date: date | None = None) -> bool:
    if is_completed(status, completed_at) or not due_date:
        return False
    try:
        due = date.fromisoformat(due_date[:10])
    except ValueError:
        return False
    return due < (ref_date or date.today())

def save_task(conn: sqlite3.Connection, d: dict[str, Any]) -> None:
    cols = ["task_id", "source_id", "title", "bucket", "goal", "status", "priority", "assignee",
            "created_by", "created_at", "due_date", "start_date", "is_recurring", "source_overdue",
            "completed_at", "completed_by", "description", "labels", "notes", "imported_at", "snapshot_date"]
    conn.execute(
        f"INSERT INTO tasks ({','.join(cols)}) VALUES ({','.join(['?']*len(cols))}) "
        f"ON CONFLICT(task_id) DO UPDATE SET " + ",".join(f"{c}=excluded.{c}" for c in cols if c != "task_id"),
        [d.get(c, "") for c in cols]
    )

def create_snapshot(conn: sqlite3.Connection, snapshot_date: str) -> None:
    # Re-running the import on the same day replaces that day's snapshot, avoiding duplicates.
    conn.execute("DELETE FROM snapshots WHERE snapshot_date=?", (snapshot_date,))
    rows = conn.execute("SELECT * FROM tasks").fetchall()
    ref = date.fromisoformat(snapshot_date)
    for r in rows:
        completed = is_completed(r["status"] or "", r["completed_at"] or "")
        late = is_overdue(r["status"] or "", r["due_date"] or "", r["completed_at"] or "", ref)
        conn.execute("""
            INSERT INTO snapshots(snapshot_date,task_id,title,status,priority,assignee,due_date,bucket,is_overdue,completed)
            VALUES(?,?,?,?,?,?,?,?,?,?)
        """, (snapshot_date, r["task_id"], r["title"], r["status"], r["priority"], r["assignee"],
              r["due_date"], r["bucket"], int(late), int(completed)))

def table_rows(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    return [dict(r) for r in conn.execute("SELECT * FROM tasks ORDER BY due_date='' ASC, due_date ASC, title ASC").fetchall()]

def compute_dashboard(rows: list[dict[str, Any]], ref_date: date | None = None) -> dict[str, Any]:
    ref_date = ref_date or date.today()
    for r in rows:
        r["normalized_status"] = normalize_status(r.get("status", ""))
        r["completed"] = is_completed(r.get("status", ""), r.get("completed_at", ""))
        r["overdue"] = is_overdue(r.get("status", ""), r.get("due_date", ""), r.get("completed_at", ""), ref_date)
        r["due_soon"] = False
        if r.get("due_date") and not r["completed"]:
            try:
                delta = (date.fromisoformat(r["due_date"][:10]) - ref_date).days
                r["due_soon"] = 0 <= delta <= 7
            except ValueError:
                pass
    total = len(rows)
    completed_count = sum(r["completed"] for r in rows)
    overdue_count = sum(r["overdue"] for r in rows)
    blocked_count = sum(r["normalized_status"] == "Bloqueado" for r in rows)
    active_count = sum(not r["completed"] for r in rows)
    priority_order = {"Urgente": 0, "Alta": 1, "Média": 2, "Media": 2, "Baixa": 3}
    statuses = ["Concluído", "Em andamento", "Não iniciado", "Bloqueado", "Não definido"]
    status_counts = {s: sum(r["normalized_status"] == s for r in rows) for s in statuses}
    priorities = {}
    for r in rows:
        key = r.get("priority") or "Não definida"
        priorities[key] = priorities.get(key, 0) + 1
    buckets = {}
    for r in rows:
        key = r.get("bucket") or "Sem categoria"
        buckets[key] = buckets.get(key, 0) + 1
    attention = [r for r in rows if r["overdue"] or r["normalized_status"] == "Bloqueado" or r["due_soon"]]
    attention.sort(key=lambda r: (not r["overdue"], not (r["normalized_status"] == "Bloqueado"), priority_order.get(r.get("priority",""), 4), r.get("due_date") or "9999"))
    return {
        "as_of": ref_date.isoformat(), "total": total, "active": active_count, "completed": completed_count,
        "completion_pct": round(100 * completed_count / total) if total else 0,
        "overdue": overdue_count, "blocked": blocked_count,
        "due_soon": sum(r["due_soon"] for r in rows),
        "status_counts": status_counts, "priorities": priorities, "buckets": buckets,
        "attention": attention[:8], "tasks": rows
    }

def read_planner_excel(content: bytes, filename: str) -> tuple[list[dict[str, Any]], list[str]]:
    warnings: list[str] = []
    try:
        xls = pd.ExcelFile(io.BytesIO(content))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Não consegui abrir o Excel: {exc}")
    sheet = "Tarefas" if "Tarefas" in xls.sheet_names else ("Dados Consolidados" if "Dados Consolidados" in xls.sheet_names else xls.sheet_names[0])
    df = pd.read_excel(xls, sheet_name=sheet)
    df.columns = [str(c).strip() for c in df.columns]
    if "Nome da tarefa" not in df.columns:
        raise HTTPException(status_code=400, detail=f"A aba '{sheet}' não possui a coluna obrigatória 'Nome da tarefa'. Abas encontradas: {', '.join(xls.sheet_names)}")
    mapped = {}
    for source_col, target_col in COLUMN_MAP.items():
        if source_col in df.columns:
            mapped[target_col] = source_col
    # Duplicate generic description headers are renamed by pandas; use the first one as description.
    if "description" not in mapped:
        candidates = [c for c in df.columns if "Descrição fictícia" in c or "Descrição" in c]
        if candidates:
            mapped["description"] = candidates[0]
    if "status" not in mapped:
        warnings.append("A coluna 'Status' não foi encontrada; os itens ficarão como 'Não definido'.")
    if "due_date" not in mapped:
        warnings.append("A coluna 'Data de conclusão' não foi encontrada; não será possível calcular atrasos por prazo.")
    if "source_id" not in mapped:
        warnings.append("A coluna de identificação da tarefa não foi encontrada; serão gerados IDs de contingência.")
    imported_at = datetime.now().isoformat(timespec="seconds")
    snapshot_date = date.today().isoformat()
    result = []
    seen: dict[str, int] = {}
    for _, row in df.iterrows():
        title = clean(row.get(mapped.get("title", ""), ""))
        if not title:
            continue
        raw_id = clean(row.get(mapped.get("source_id", ""), ""))
        # Planner IDs should be stable and unique. Masked/repeated IDs in mock files need a fallback.
        if not raw_id or raw_id.casefold().startswith("descrição fictícia") or raw_id.casefold().startswith("descricao ficticia"):
            seed = "|".join([title, clean(row.get(mapped.get("assignee", ""), "")), clean(row.get(mapped.get("created_at", ""), ""))])
            raw_id = "AUTO-" + hashlib.sha1(seed.encode("utf-8")).hexdigest()[:12].upper()
        seen[raw_id] = seen.get(raw_id, 0) + 1
        task_id = raw_id if seen[raw_id] == 1 else f"{raw_id}-DUP{seen[raw_id]}"
        if seen[raw_id] > 1:
            warnings.append(f"Identificador duplicado detectado para '{title}'; foi criado um ID temporário. Verifique a origem.")
        def get(field: str) -> str:
            col = mapped.get(field)
            return clean(row.get(col, "")) if col else ""
        status = normalize_status(get("status"))
        due_date = parse_date(row.get(mapped.get("due_date", ""), "")) if mapped.get("due_date") else ""
        created_at = parse_date(row.get(mapped.get("created_at", ""), "")) if mapped.get("created_at") else ""
        start_date = parse_date(row.get(mapped.get("start_date", ""), "")) if mapped.get("start_date") else ""
        completed_at = parse_date(row.get(mapped.get("completed_at", ""), "")) if mapped.get("completed_at") else ""
        result.append({
            "task_id": task_id, "source_id": get("source_id"), "title": title, "bucket": get("bucket"),
            "goal": get("goal"), "status": status, "priority": get("priority"), "assignee": get("assignee"),
            "created_by": get("created_by"), "created_at": created_at, "due_date": due_date,
            "start_date": start_date, "is_recurring": get("is_recurring"), "source_overdue": get("source_overdue"),
            "completed_at": completed_at, "completed_by": get("completed_by"), "description": get("description"),
            "labels": get("labels"), "notes": get("notes"), "imported_at": imported_at, "snapshot_date": snapshot_date
        })
    if not result:
        raise HTTPException(status_code=400, detail=f"Nenhuma tarefa com nome foi encontrada na aba '{sheet}'.")
    return result, warnings

@app.on_event("startup")
def startup() -> None:
    init_db()

@app.get("/", response_class=HTMLResponse)
def home():
    index_path = APP_DIR / "templates" / "index.html"

    if not index_path.is_file():
        raise HTTPException(
            status_code=500,
            detail="Arquivo da interface não encontrado."
        )

    return HTMLResponse(
        index_path.read_text(encoding="utf-8")
    )

@app.get("/api/dashboard")
def dashboard():
    with connect() as conn:
        rows = table_rows(conn)
        imports = [dict(r) for r in conn.execute("SELECT * FROM imports ORDER BY import_id DESC LIMIT 5").fetchall()]
        snapshot_dates = [r[0] for r in conn.execute("SELECT DISTINCT snapshot_date FROM snapshots ORDER BY snapshot_date DESC LIMIT 8").fetchall()]
    data = compute_dashboard(rows)
    data["imports"] = imports
    data["snapshot_dates"] = snapshot_dates
    return JSONResponse(data)

@app.post("/api/import")
async def import_excel(file: UploadFile = File(...)):
    filename = file.filename or "planner_export.xlsx"
    if not filename.lower().endswith((".xlsx", ".xlsm", ".xls")):
        raise HTTPException(status_code=400, detail="Envie um arquivo Excel (.xlsx, .xlsm ou .xls).")
    content = await file.read()
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="O arquivo excede o limite de 15 MB.")
    tasks, warnings = read_planner_excel(content, filename)
    with connect() as conn:
        # The workbook is a full export of a plan, so replace the current-state table.
        # Historical snapshots remain. If importing multiple plans, add a plan_id dimension first.
        conn.execute("DELETE FROM tasks")
        for task in tasks:
            save_task(conn, task)
        snapshot_date = date.today().isoformat()
        create_snapshot(conn, snapshot_date)
        conn.execute(
            "INSERT INTO imports(filename, imported_at, rows_read, rows_loaded, warnings) VALUES(?,?,?,?,?)",
            (filename, datetime.now().isoformat(timespec="seconds"), len(tasks), len(tasks), json.dumps(warnings, ensure_ascii=False))
        )
    return {"ok": True, "filename": filename, "rows_loaded": len(tasks), "snapshot_date": date.today().isoformat(), "warnings": warnings}

@app.get("/api/tasks")
def tasks(status: str = "", priority: str = "", assignee: str = "", q: str = ""):
    with connect() as conn:
        rows = table_rows(conn)
    enriched = compute_dashboard(rows)["tasks"]
    if status:
        enriched = [r for r in enriched if r["normalized_status"] == status]
    if priority:
        enriched = [r for r in enriched if (r.get("priority") or "Não definida") == priority]
    if assignee:
        enriched = [r for r in enriched if (r.get("assignee") or "Sem responsável") == assignee]
    if q:
        qf = q.casefold()
        enriched = [r for r in enriched if qf in " ".join(str(r.get(k) or "") for k in ("title","bucket","assignee","labels","notes")).casefold()]
    return enriched

@app.get("/api/export.csv")
def export_csv():
    with connect() as conn:
        rows = table_rows(conn)
    df = pd.DataFrame(compute_dashboard(rows)["tasks"])
    if df.empty:
        df = pd.DataFrame(columns=["task_id", "title", "status", "priority", "assignee", "due_date", "overdue"])
    output = io.StringIO()
    df.to_csv(output, index=False, sep=";", encoding="utf-8-sig")
    return StreamingResponse(iter([output.getvalue()]), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": "attachment; filename=devices_moveis_tarefas.csv"})

@app.get("/api/history")
def history():
    with connect() as conn:
        dates = [r[0] for r in conn.execute("SELECT DISTINCT snapshot_date FROM snapshots ORDER BY snapshot_date ASC").fetchall()]
        result = []
        for d in dates:
            rows = [dict(r) for r in conn.execute("SELECT * FROM snapshots WHERE snapshot_date=?", (d,)).fetchall()]
            total = len(rows)
            done = sum(r["completed"] for r in rows)
            result.append({"date": d, "total": total, "completed": done, "overdue": sum(r["is_overdue"] for r in rows), "completion_pct": round(done*100/total) if total else 0})
    return result

@app.get("/health")
def health():
    return {"status": "ok", "app": "devices-moveis-pilot"}
