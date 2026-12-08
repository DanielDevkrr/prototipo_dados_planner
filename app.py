from __future__ import annotations

import hashlib
import io
import json
import os
import re
import sqlite3
from collections import Counter
from contextlib import asynccontextmanager, contextmanager
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Iterator

import pandas as pd
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles


APP_DIR = Path(__file__).resolve().parent
DATA_DIR = Path(os.getenv("DEVICES_DATA_DIR", APP_DIR / "data"))
DB_PATH = DATA_DIR / "devices_projects.db"
MAX_UPLOAD_BYTES = 15 * 1024 * 1024
DEMO_FILENAME = "dados_demo_sinteticos.xlsx (dados de demonstração)"


# Each field accepts the header names seen in Planner exports (PT-BR and EN) and in
# the internal mock. Matching is case-insensitive. Mapping stays explicit so that
# unexpected workbook changes are reported rather than guessed.
COLUMN_ALIASES: dict[str, list[str]] = {
    "source_id": ["Identificação da tarefa", "ID da tarefa", "Task ID"],
    "title": ["Nome da tarefa", "Task Name"],
    "bucket": ["Nome do Bucket", "Bucket", "Categoria", "Bucket Name"],
    "goal": ["Meta", "Goal"],
    "status": ["Progresso", "Status", "Progress"],
    "priority": ["Prioridade", "Priority"],
    "assignee": ["Atribuído a", "Assigned To"],
    "created_by": ["Criado por", "Created By"],
    "created_at": ["Criado em", "Created Date"],
    "due_date": ["Data de conclusão", "Data de vencimento", "Due Date"],
    "start_date": ["Data de início", "Start Date"],
    "is_recurring": ["É Recorrente", "Is Recurring"],
    "source_overdue": ["Atrasados", "Atrasada", "Late"],
    "completed_at": ["Concluído em", "Concluída em", "Completed Date"],
    "completed_by": ["Concluída por", "Concluído por", "Completed By"],
    "description": ["Descrição", "Description"],
    "labels": ["Rótulos", "Labels"],
    "notes": ["Notas", "Notes"],
}

TASK_COLUMNS = [
    "task_id", "source_id", "title", "bucket", "goal", "status", "priority", "assignee",
    "created_by", "created_at", "due_date", "start_date", "is_recurring", "source_overdue",
    "completed_at", "completed_by", "description", "labels", "notes", "imported_at", "snapshot_date",
]

STATUSES = ["Concluído", "Em andamento", "Não iniciado", "Bloqueado", "Não definido"]
BLOCKED_TERMS = ("bloque", "imped", "blocked")

# Planner's own priority scale is Urgente / Importante / Média / Baixa. "Alta" is
# accepted as a synonym of "Importante" for spreadsheets built by hand.
PRIORITY_CANONICAL = {
    "urgente": "Urgente", "urgent": "Urgente",
    "importante": "Importante", "important": "Importante", "alta": "Importante", "high": "Importante",
    "média": "Média", "media": "Média", "medium": "Média",
    "baixa": "Baixa", "low": "Baixa",
}
PRIORITY_ORDER = {"Urgente": 0, "Importante": 1, "Média": 2, "Baixa": 3}

CSV_COLUMNS = [
    "task_id", "title", "bucket", "normalized_status", "priority", "assignee", "start_date",
    "due_date", "completed_at", "completed", "overdue", "due_soon", "labels", "created_by", "created_at",
]


# --------------------------------------------------------------------------- database

@contextmanager
def db() -> Iterator[sqlite3.Connection]:
    """Open a connection, commit on success, roll back on error, and always close it."""
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def _add_column_if_missing(conn: sqlite3.Connection, table: str, column: str, ddl: str) -> None:
    existing = {r["name"] for r in conn.execute(f"PRAGMA table_info({table})")}
    if column not in existing:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}")


def init_db() -> None:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with db() as conn:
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
                completed INTEGER NOT NULL,
                is_demo INTEGER NOT NULL DEFAULT 0
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS imports (
                import_id INTEGER PRIMARY KEY AUTOINCREMENT,
                filename TEXT NOT NULL,
                imported_at TEXT NOT NULL,
                rows_read INTEGER NOT NULL,
                rows_loaded INTEGER NOT NULL,
                warnings TEXT NOT NULL,
                is_demo INTEGER NOT NULL DEFAULT 0
            )
        """)
        # Databases created by v0.1 lack the demo flag: add it and tag the old demo rows.
        for table in ("snapshots", "imports"):
            _add_column_if_missing(conn, table, "is_demo", "INTEGER NOT NULL DEFAULT 0")
        conn.execute("UPDATE imports SET is_demo=1 WHERE filename=?", (DEMO_FILENAME,))
        conn.execute("UPDATE snapshots SET is_demo=1 WHERE snapshot_date IN "
                     "(SELECT substr(imported_at, 1, 10) FROM imports WHERE is_demo=1)")
        has_tasks = conn.execute("SELECT COUNT(*) FROM tasks").fetchone()[0]
        has_imports = conn.execute("SELECT COUNT(*) FROM imports").fetchone()[0]
        if not has_tasks and not has_imports:
            seed_demo_data(conn)


# Synthetic demo plan: (id, title, progress, priority, assignee, bucket, due offset in days,
# completion offset or None, labels, creation offset). Offsets are relative to today, so the
# demo always looks "live". No real company data is bundled.
DEMO_TASKS = [
    ("DM-001", "Validar versão de software — dispositivo A", "Em andamento", "Importante", "Ana", "Homologação", 3, None, "", -20),
    ("DM-002", "Executar testes de conectividade 5G", "Não iniciado", "Média", "Bruno", "Testes", 7, None, "", -20),
    ("DM-003", "Revisar documentação técnica do fabricante", "Concluído", "Baixa", "Carla", "Documentação", -20, -22, "", -42),
    ("DM-004", "Analisar falha de registro na rede", "Em andamento", "Importante", "Ana", "Análise", -2, None, "", -42),
    ("DM-005", "Preparar relatório de homologação", "Não iniciado", "Média", "Diego", "Documentação", 12, None, "", -20),
    ("DM-006", "Validar correção de segurança", "Em andamento", "Urgente", "Bruno", "Homologação", -1, None, "Bloqueado", -42),
    ("DM-007", "Atualizar matriz de compatibilidade", "Em andamento", "Média", "Carla", "Documentação", 4, None, "", -42),
    ("DM-008", "Consolidar evidências de testes", "Concluído", "Baixa", "Diego", "Testes", -8, -9, "", -42),
    ("DM-009", "Investigar comportamento em dual-SIM", "Em andamento", "Importante", "Ana", "Análise", 1, None, "", -42),
    ("DM-010", "Planejar ciclo de validação do próximo mês", "Não iniciado", "Média", "Bruno", "Planejamento", 15, None, "", -20),
    ("DM-011", "Testar autonomia de bateria — dispositivo B", "Concluído", "Média", "Elisa", "Testes", -14, -15, "", -42),
    ("DM-012", "Homologar firmware do roteador 5G", "Concluído", "Importante", "Elisa", "Homologação", -28, -30, "", -42),
    ("DM-013", "Mapear requisitos da operadora parceira", "Concluído", "Média", "Diego", "Planejamento", -35, -34, "", -42),
    ("DM-014", "Reproduzir falha de VoLTE em campo", "Em andamento", "Urgente", "Ana", "Análise", -5, None, "Bloqueado; Campo", -42),
    ("DM-015", "Revisar plano de testes de eSIM", "Concluído", "Média", "Carla", "Testes", -3, -4, "", -42),
    ("DM-016", "Definir critérios de aceite do piloto", "Não iniciado", "Baixa", "Elisa", "Planejamento", 25, None, "", -20),
    ("DM-017", "Calibrar bancada de RF", "Concluído", "Importante", "Bruno", "Testes", -10, -6, "", -42),
    ("DM-018", "Atualizar inventário de aparelhos", "Em andamento", "Baixa", "Elisa", "Documentação", 9, None, "", -20),
]
DEMO_WEEKS = 6


def seed_demo_data(conn: sqlite3.Connection) -> None:
    """Synthetic demo plan plus a few weeks of history derived from its own dates."""
    today = date.today()
    now = datetime.now().isoformat(timespec="seconds")
    for sid, title, status, priority, assignee, bucket, due, done, labels, created in DEMO_TASKS:
        completed = (today + timedelta(days=done)).isoformat() if done is not None else ""
        save_task(conn, {
            "task_id": sid, "source_id": sid, "title": title, "bucket": bucket, "goal": "",
            "status": status, "priority": priority, "assignee": assignee, "created_by": "Equipe Devices",
            "created_at": (today + timedelta(days=created)).isoformat(),
            "due_date": (today + timedelta(days=due)).isoformat(),
            "start_date": (today + timedelta(days=created)).isoformat(),
            "is_recurring": "Não", "source_overdue": "", "completed_at": completed,
            "completed_by": assignee if completed else "",
            "description": "Tarefa fictícia criada para demonstrar o painel.", "labels": labels, "notes": "",
            "imported_at": now, "snapshot_date": today.isoformat(),
        })
    # Past weekly snapshots: what the plan looked like on each date, judged by created/completed dates.
    for weeks_ago in range(DEMO_WEEKS - 1, 0, -1):
        create_snapshot(conn, (today - timedelta(weeks=weeks_ago)).isoformat(), is_demo=True, as_of_dates=True)
    create_snapshot(conn, today.isoformat(), is_demo=True)
    conn.execute(
        "INSERT INTO imports(filename, imported_at, rows_read, rows_loaded, warnings, is_demo) VALUES(?,?,?,?,?,1)",
        (DEMO_FILENAME, now, len(DEMO_TASKS), len(DEMO_TASKS),
         json.dumps(["A base inicial contém somente dados fictícios para demonstrar o piloto."], ensure_ascii=False)),
    )


def save_task(conn: sqlite3.Connection, d: dict[str, Any]) -> None:
    conn.execute(
        f"INSERT INTO tasks ({','.join(TASK_COLUMNS)}) VALUES ({','.join('?' * len(TASK_COLUMNS))}) "
        "ON CONFLICT(task_id) DO UPDATE SET " + ",".join(f"{c}=excluded.{c}" for c in TASK_COLUMNS[1:]),
        [d.get(c, "") for c in TASK_COLUMNS],
    )


def create_snapshot(conn: sqlite3.Connection, snapshot_date: str, is_demo: bool = False,
                    as_of_dates: bool = False) -> None:
    """Store how every task stood on snapshot_date.

    With as_of_dates, the snapshot is rebuilt for a past date from the tasks' own dates:
    tasks created later are left out and a task counts as done only from its completion date.
    """
    # Re-running the import on the same day replaces that day's snapshot, avoiding duplicates.
    conn.execute("DELETE FROM snapshots WHERE snapshot_date=?", (snapshot_date,))
    ref = date.fromisoformat(snapshot_date)
    for r in conn.execute("SELECT * FROM tasks").fetchall():
        status, completed_at = r["status"] or "", r["completed_at"] or ""
        if as_of_dates:
            if r["created_at"] and r["created_at"] > snapshot_date:
                continue
            if completed_at and completed_at > snapshot_date:
                status, completed_at = "Em andamento", ""
        conn.execute("""
            INSERT INTO snapshots(snapshot_date,task_id,title,status,priority,assignee,due_date,bucket,
                                  is_overdue,completed,is_demo)
            VALUES(?,?,?,?,?,?,?,?,?,?,?)
        """, (snapshot_date, r["task_id"], r["title"], effective_status(status, r["labels"], completed_at),
              r["priority"], r["assignee"], r["due_date"], r["bucket"],
              int(is_overdue(status, r["due_date"] or "", completed_at, ref)),
              int(is_completed(status, completed_at)), int(is_demo)))


def table_rows(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    return [dict(r) for r in conn.execute(
        "SELECT * FROM tasks ORDER BY due_date='' ASC, due_date ASC, title ASC").fetchall()]


# --------------------------------------------------------------------------- business rules

def clean(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, (pd.Timestamp, datetime, date)):
        return "" if pd.isna(value) else value.isoformat()[:10]
    try:
        if pd.isna(value):
            return ""
    except (TypeError, ValueError):
        pass
    return str(value).strip()


def parse_date(value: Any) -> str:
    raw = clean(value)
    if not raw:
        return ""
    try:
        # ISO dates parse without day-first ambiguity; anything else is read as DD/MM/YYYY.
        if len(raw) >= 10 and raw[4:5] == "-" and raw[7:8] == "-":
            return date.fromisoformat(raw[:10]).isoformat()
        return pd.to_datetime(raw, dayfirst=True, errors="raise").date().isoformat()
    except (ValueError, TypeError, OverflowError):
        return ""


def normalize_status(value: str | None) -> str:
    s = (value or "").strip().casefold()
    if not s:
        return "Não definido"
    if any(x in s for x in ("conclu", "completed", "done")):
        return "Concluído"
    if any(x in s for x in BLOCKED_TERMS):
        return "Bloqueado"
    if any(x in s for x in ("andamento", "progress")):
        return "Em andamento"
    if any(x in s for x in ("não iniciad", "nao iniciad", "not started", "novo")):
        return "Não iniciado"
    return (value or "").strip()


def normalize_priority(value: str | None) -> str:
    raw = (value or "").strip()
    return PRIORITY_CANONICAL.get(raw.casefold(), raw)


def has_blocked_label(labels: str | None) -> bool:
    s = (labels or "").casefold()
    return any(x in s for x in BLOCKED_TERMS)


def is_completed(status: str | None, completed_at: str | None = "") -> bool:
    return normalize_status(status) == "Concluído" or bool(completed_at)


def effective_status(status: str | None, labels: str | None = "", completed_at: str | None = "") -> str:
    """Planner has no 'blocked' progress value; teams flag it with a label instead."""
    if is_completed(status, completed_at):
        return "Concluído"
    if has_blocked_label(labels):
        return "Bloqueado"
    return normalize_status(status)


def is_overdue(status: str, due_date: str, completed_at: str = "", ref_date: date | None = None) -> bool:
    if is_completed(status, completed_at) or not due_date:
        return False
    try:
        due = date.fromisoformat(due_date[:10])
    except ValueError:
        return False
    return due < (ref_date or date.today())


def compute_dashboard(rows: list[dict[str, Any]], ref_date: date | None = None) -> dict[str, Any]:
    ref_date = ref_date or date.today()
    for r in rows:
        r["normalized_status"] = effective_status(r.get("status"), r.get("labels"), r.get("completed_at"))
        r["priority"] = normalize_priority(r.get("priority"))
        r["completed"] = r["normalized_status"] == "Concluído"
        r["overdue"] = is_overdue(r.get("status") or "", r.get("due_date") or "", r.get("completed_at") or "", ref_date)
        r["due_soon"] = False
        if r.get("due_date") and not r["completed"]:
            try:
                r["due_soon"] = 0 <= (date.fromisoformat(r["due_date"][:10]) - ref_date).days <= 7
            except ValueError:
                pass
    total = len(rows)
    completed_count = sum(r["completed"] for r in rows)
    status_counts = {s: 0 for s in STATUSES}
    for r in rows:
        status_counts[r["normalized_status"]] = status_counts.get(r["normalized_status"], 0) + 1
    priorities = Counter(r["priority"] or "Não definida" for r in rows)
    buckets = Counter(r.get("bucket") or "Sem categoria" for r in rows)
    attention = [r for r in rows if r["overdue"] or r["normalized_status"] == "Bloqueado" or r["due_soon"]]
    attention.sort(key=lambda r: (not r["overdue"], r["normalized_status"] != "Bloqueado",
                                  PRIORITY_ORDER.get(r["priority"], 4), r.get("due_date") or "9999"))
    return {
        "as_of": ref_date.isoformat(), "total": total, "active": total - completed_count,
        "completed": completed_count,
        "completion_pct": round(100 * completed_count / total) if total else 0,
        "overdue": sum(r["overdue"] for r in rows),
        "blocked": status_counts.get("Bloqueado", 0),
        "due_soon": sum(r["due_soon"] for r in rows),
        "status_counts": status_counts,
        "priorities": dict(sorted(priorities.items(), key=lambda kv: PRIORITY_ORDER.get(kv[0], 4))),
        "buckets": dict(buckets), "attention": attention[:8], "tasks": rows,
    }


# --------------------------------------------------------------------------- Excel import

def map_columns(columns: list[str]) -> dict[str, str]:
    by_key = {c.casefold(): c for c in columns}
    mapped: dict[str, str] = {}
    for field, aliases in COLUMN_ALIASES.items():
        for alias in aliases:
            if alias.casefold() in by_key:
                mapped[field] = by_key[alias.casefold()]
                break
    if "description" not in mapped:
        # Mock files may carry a placeholder header such as "Descrição fictícia ...".
        candidates = [c for c in columns if c.casefold().startswith(("descrição", "descricao"))]
        if candidates:
            mapped["description"] = candidates[0]
    return mapped


def fallback_id(title: str, created_by: str, created_at: str, bucket: str) -> str:
    # Assignee and status change often, so they are left out of the key. A renamed task
    # still gets a new ID: only a real Planner ID is fully stable.
    seed = "|".join([title, created_by, created_at, bucket])
    return "AUTO-" + hashlib.sha1(seed.encode("utf-8")).hexdigest()[:12].upper()


def read_planner_excel(content: bytes, filename: str) -> tuple[list[dict[str, Any]], list[str], int]:
    """Return (tasks, warnings, rows_read)."""
    warnings: list[str] = []
    try:
        xls = pd.ExcelFile(io.BytesIO(content))
        sheet = next((s for s in ("Tarefas", "Tasks", "Dados Consolidados") if s in xls.sheet_names),
                     xls.sheet_names[0])
        df = pd.read_excel(xls, sheet_name=sheet)
    except ImportError as exc:
        raise HTTPException(status_code=400, detail=f"Formato não suportado neste servidor: {exc}")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Não consegui ler o Excel '{filename}': {exc}")

    df.columns = [str(c).strip() for c in df.columns]
    mapped = map_columns(list(df.columns))
    if "title" not in mapped:
        raise HTTPException(
            status_code=400,
            detail=f"A aba '{sheet}' não possui a coluna obrigatória 'Nome da tarefa'. "
                   f"Abas encontradas: {', '.join(xls.sheet_names)}")
    if "status" not in mapped:
        warnings.append("A coluna 'Progresso'/'Status' não foi encontrada; os itens ficarão como 'Não definido'.")
    if "due_date" not in mapped:
        warnings.append("A coluna 'Data de conclusão' não foi encontrada; não será possível calcular atrasos por prazo.")

    def cell(row: pd.Series, field: str) -> Any:
        col = mapped.get(field)
        return row[col] if col else ""

    rows = [row for _, row in df.iterrows() if clean(cell(row, "title"))]
    rows_read = len(df)
    skipped = rows_read - len(rows)
    if skipped:
        warnings.append(f"{skipped} linha(s) sem 'Nome da tarefa' foram ignoradas.")
    if not rows:
        raise HTTPException(status_code=400, detail=f"Nenhuma tarefa com nome foi encontrada na aba '{sheet}'.")

    # A masked or broken ID column (mostly repeated values) is worse than no column.
    use_source_id = "source_id" in mapped
    if use_source_id:
        ids = [clean(cell(r, "source_id")) for r in rows]
        filled = [i for i in ids if i]
        if not filled or len(set(filled)) < len(filled) / 2:
            use_source_id = False
            warnings.append("A coluna de identificação da tarefa está vazia ou repetida; foram gerados IDs "
                            "de contingência. Renomear uma tarefa fará com que ela apareça como nova no histórico.")
    else:
        warnings.append("A coluna de identificação da tarefa não foi encontrada; foram gerados IDs de contingência. "
                        "Renomear uma tarefa fará com que ela apareça como nova no histórico.")

    imported_at = datetime.now().isoformat(timespec="seconds")
    snapshot_date = date.today().isoformat()
    seen: Counter[str] = Counter()
    duplicates: list[str] = []
    result = []
    for row in rows:
        def get(field: str) -> str:
            return clean(cell(row, field))

        title = get("title")
        created_at = parse_date(cell(row, "created_at"))
        raw_id = get("source_id") if use_source_id else ""
        if not raw_id:
            raw_id = fallback_id(title, get("created_by"), created_at, get("bucket"))
        seen[raw_id] += 1
        task_id = raw_id if seen[raw_id] == 1 else f"{raw_id}-DUP{seen[raw_id]}"
        if seen[raw_id] > 1:
            duplicates.append(title)
        result.append({
            "task_id": task_id, "source_id": get("source_id"), "title": title, "bucket": get("bucket"),
            "goal": get("goal"), "status": normalize_status(get("status")),
            "priority": normalize_priority(get("priority")), "assignee": get("assignee"),
            "created_by": get("created_by"), "created_at": created_at,
            "due_date": parse_date(cell(row, "due_date")), "start_date": parse_date(cell(row, "start_date")),
            "is_recurring": get("is_recurring"), "source_overdue": get("source_overdue"),
            "completed_at": parse_date(cell(row, "completed_at")), "completed_by": get("completed_by"),
            "description": get("description"), "labels": get("labels"), "notes": get("notes"),
            "imported_at": imported_at, "snapshot_date": snapshot_date,
        })
    if duplicates:
        sample = ", ".join(f"'{t}'" for t in duplicates[:3]) + ("…" if len(duplicates) > 3 else "")
        warnings.append(f"{len(duplicates)} identificador(es) duplicado(s) receberam ID temporário "
                        f"(ex.: {sample}). Verifique a origem.")
    return result, warnings, rows_read


# --------------------------------------------------------------------------- API

@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(title="Devices Móveis | Gestão Executiva", version="0.2.0", lifespan=lifespan)
# The React interface (frontend/) is built into web/ by `npm run build`.
WEB_DIR = APP_DIR / "web"
# check_dir=False: the folder may only appear after a build, without restarting the server.
app.mount("/assets", StaticFiles(directory=WEB_DIR / "assets", check_dir=False), name="assets")

MISSING_BUILD_PAGE = """<!doctype html><html lang="pt-BR"><meta charset="utf-8">
<title>Devices Móveis | Gestão Executiva</title>
<body style="font-family:system-ui;max-width:560px;margin:80px auto;line-height:1.6">
<h1>Devices Móveis</h1>
<p>A interface ainda não foi gerada. Rode, na pasta <code>frontend/</code>:</p>
<pre>npm install
npm run build</pre>
<p>A API continua disponível em <code>/api/dashboard</code>.</p></body></html>"""


@app.get("/", response_class=HTMLResponse)
def home():
    index_path = WEB_DIR / "index.html"
    if not index_path.is_file():
        return HTMLResponse(MISSING_BUILD_PAGE, status_code=503)
    return HTMLResponse(index_path.read_text(encoding="utf-8"))


def dashboard_data() -> dict[str, Any]:
    with db() as conn:
        rows = table_rows(conn)
        imports = [dict(r) for r in conn.execute(
            "SELECT * FROM imports ORDER BY import_id DESC LIMIT 5").fetchall()]
        snapshot_dates = [r[0] for r in conn.execute(
            "SELECT DISTINCT snapshot_date FROM snapshots ORDER BY snapshot_date DESC LIMIT 8").fetchall()]
    data = compute_dashboard(rows)
    data["imports"] = imports
    data["snapshot_dates"] = snapshot_dates
    data["is_demo"] = bool(imports) and bool(imports[0]["is_demo"])
    return data


@app.get("/api/dashboard")
def dashboard():
    return JSONResponse(dashboard_data())


@app.post("/api/import")
async def import_excel(file: UploadFile = File(...)):
    filename = file.filename or "planner_export.xlsx"
    if not filename.lower().endswith((".xlsx", ".xlsm", ".xls")):
        raise HTTPException(status_code=400, detail="Envie um arquivo Excel (.xlsx, .xlsm ou .xls).")
    content = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="O arquivo excede o limite de 15 MB.")
    # pandas parsing is CPU-bound: keep it off the event loop.
    tasks, warnings, rows_read = await run_in_threadpool(read_planner_excel, content, filename)
    snapshot_date = date.today().isoformat()
    with db() as conn:
        # The workbook is a full export of a plan, so replace the current-state table.
        # Demo history is dropped on the first real import; real snapshots remain.
        # If importing multiple plans, add a plan_id dimension first.
        conn.execute("DELETE FROM tasks")
        conn.execute("DELETE FROM snapshots WHERE is_demo=1")
        conn.execute("DELETE FROM imports WHERE is_demo=1")
        for task in tasks:
            save_task(conn, task)
        create_snapshot(conn, snapshot_date)
        conn.execute(
            "INSERT INTO imports(filename, imported_at, rows_read, rows_loaded, warnings) VALUES(?,?,?,?,?)",
            (filename, datetime.now().isoformat(timespec="seconds"), rows_read, len(tasks),
             json.dumps(warnings, ensure_ascii=False)),
        )
    return {"ok": True, "filename": filename, "rows_read": rows_read, "rows_loaded": len(tasks),
            "snapshot_date": snapshot_date, "warnings": warnings}


@app.get("/api/export.csv")
def export_csv():
    with db() as conn:
        rows = compute_dashboard(table_rows(conn))["tasks"]
    df = pd.DataFrame(rows, columns=CSV_COLUMNS)
    # The BOM lets Excel on Windows detect UTF-8 and show accents correctly.
    body = df.to_csv(index=False, sep=";").encode("utf-8-sig")
    return Response(body, media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": "attachment; filename=devices_moveis_tarefas.csv"})


def history_data() -> list[dict[str, Any]]:
    with db() as conn:
        rows = conn.execute("""
            SELECT snapshot_date AS date, COUNT(*) AS total, SUM(completed) AS completed,
                   SUM(is_overdue) AS overdue, SUM(status = 'Bloqueado') AS blocked
            FROM snapshots GROUP BY snapshot_date ORDER BY snapshot_date ASC
        """).fetchall()
    return [{**dict(r), "completion_pct": round(r["completed"] * 100 / r["total"]) if r["total"] else 0}
            for r in rows]


@app.get("/api/history")
def history():
    return history_data()


# --------------------------------------------------------------------------- standalone report

def _json_for_script(data: Any) -> str:
    """JSON that is safe inside a <script> tag: task titles come from Excel and may contain '</script>'."""
    text = json.dumps(data, ensure_ascii=False)
    for ch, code in (("<", "\\u003c"), (">", "\\u003e"), ("&", "\\u0026"), ("\u2028", "\\u2028"), ("\u2029", "\\u2029")):
        text = text.replace(ch, code)
    return text


def build_report_html() -> str:
    """The built interface as ONE html file: CSS, JS and the current data inlined.

    The page reads window.__REPORT_DATA__ instead of calling the API, so it opens
    from an e-mail attachment with no server.
    """
    html = (WEB_DIR / "index.html").read_text(encoding="utf-8")

    def asset(path: str) -> str:
        file = (WEB_DIR / path.lstrip("/")).resolve()
        if WEB_DIR.resolve() not in file.parents:
            raise HTTPException(status_code=500, detail="Caminho de arquivo inválido no build.")
        return file.read_text(encoding="utf-8")

    html = re.sub(
        r'<link rel="stylesheet"[^>]*href="(/assets/[^"]+\.css)"[^>]*>',
        lambda m: "<style>" + asset(m.group(1)).replace("</style", "<\\/style") + "</style>",
        html,
    )
    html = re.sub(r'<link rel="modulepreload"[^>]*>', "", html)
    payload = {
        "dashboard": dashboard_data(),
        "history": history_data(),
        "generated_at": datetime.now().isoformat(timespec="minutes"),
    }
    data_tag = f"<script>window.__REPORT_DATA__ = {_json_for_script(payload)};</script>"
    html, count = re.subn(
        r'<script type="module"[^>]*src="(/assets/[^"]+\.js)"[^>]*></script>',
        lambda m: data_tag + '<script type="module">' + asset(m.group(1)).replace("</script", "<\\/script") + "</script>",
        html,
    )
    if count != 1:
        raise HTTPException(status_code=500, detail="Build da interface inesperado: rode `npm run build` em frontend/.")
    return html


@app.get("/api/report.html")
def report():
    if not (WEB_DIR / "index.html").is_file():
        return HTMLResponse(MISSING_BUILD_PAGE, status_code=503)
    filename = f"relatorio_devices_moveis_{date.today().isoformat()}.html"
    return HTMLResponse(build_report_html(), headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@app.get("/health")
def health():
    return {"status": "ok", "app": "devices-moveis-pilot"}
