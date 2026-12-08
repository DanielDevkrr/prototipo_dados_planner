import sqlite3

import app as app_module
from conftest import make_excel, upload

PLANNER_ROWS = [
    {"Identificação da tarefa": "abc1", "Nome da tarefa": "Homologar modem", "Nome do Bucket": "Testes",
     "Progresso": "Em andamento", "Prioridade": "Importante", "Atribuído a": "Ana",
     "Data de conclusão": "01/01/2020", "Rótulos": "Bloqueado"},
    {"Identificação da tarefa": "abc2", "Nome da tarefa": "Relatório final", "Nome do Bucket": "Docs",
     "Progresso": "Concluída", "Prioridade": "Baixa", "Atribuído a": "Bruno",
     "Data de conclusão": "01/01/2020", "Concluído em": "02/01/2020"},
    {"Identificação da tarefa": "abc3", "Nome da tarefa": None, "Progresso": "Em andamento"},  # no title
]


def test_health(client):
    assert client.get("/health").json()["status"] == "ok"


def test_home_serves_page(client):
    r = client.get("/")
    assert r.status_code == 200 and "Devices Móveis" in r.text


def test_fresh_database_is_seeded_with_demo(client):
    d = client.get("/api/dashboard").json()
    assert d["total"] == len(app_module.DEMO_TASKS)
    assert d["is_demo"] is True
    assert d["blocked"] == 2  # the demo flags blocking with a label, like Planner teams do
    history = client.get("/api/history").json()
    assert len(history) == app_module.DEMO_WEEKS
    # History is rebuilt from the demo's own dates, so completion only grows over time.
    pcts = [h["completed"] for h in history]
    assert pcts == sorted(pcts) and pcts[0] < pcts[-1]
    assert history[0]["total"] < history[-1]["total"]  # tasks created later are absent early on


def test_import_replaces_demo_and_its_history(client):
    r = upload(client, make_excel(PLANNER_ROWS))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["rows_read"] == 3
    assert body["rows_loaded"] == 2
    assert any("sem 'Nome da tarefa'" in w for w in body["warnings"])

    d = client.get("/api/dashboard").json()
    assert d["is_demo"] is False
    assert d["total"] == 2
    assert d["blocked"] == 1
    assert d["overdue"] == 1
    assert all(not i["is_demo"] for i in d["imports"])
    assert {t["task_id"] for t in d["tasks"]} == {"abc1", "abc2"}

    history = client.get("/api/history").json()
    assert len(history) == 1  # demo snapshot dropped; only today's real one remains
    assert history[0]["total"] == 2 and history[0]["completed"] == 1


def test_masked_id_column_falls_back_to_generated_ids(client):
    rows = [{"Identificação da tarefa": "XXXX", "Nome da tarefa": f"Tarefa {i}", "Progresso": "Não iniciado"}
            for i in range(4)]
    body = upload(client, make_excel(rows)).json()
    assert any("IDs de contingência" in w for w in body["warnings"])
    ids = [t["task_id"] for t in client.get("/api/dashboard").json()["tasks"]]
    assert len(set(ids)) == 4 and all(i.startswith("AUTO-") for i in ids)


def test_duplicate_ids_produce_one_aggregated_warning(client):
    rows = [{"Identificação da tarefa": f"id{i}", "Nome da tarefa": f"T{i}"} for i in range(5)]
    rows += [{"Identificação da tarefa": "id0", "Nome da tarefa": "Repetida A"},
             {"Identificação da tarefa": "id1", "Nome da tarefa": "Repetida B"}]
    body = upload(client, make_excel(rows)).json()
    dup_warnings = [w for w in body["warnings"] if "duplicado" in w]
    assert len(dup_warnings) == 1 and dup_warnings[0].startswith("2 ")
    assert body["rows_loaded"] == 7


def test_falls_back_to_first_sheet_and_warns_on_missing_columns(client):
    body = upload(client, make_excel([{"Nome da tarefa": "Só o nome"}], sheet="Planilha1")).json()
    assert body["rows_loaded"] == 1
    joined = " ".join(body["warnings"])
    assert "Progresso" in joined and "Data de conclusão" in joined


def test_import_rejects_bad_inputs(client):
    assert upload(client, b"x", filename="dados.csv").status_code == 400
    assert upload(client, b"not an excel file").status_code == 400
    r = upload(client, make_excel([{"Titulo": "sem coluna obrigatória"}]))
    assert r.status_code == 400 and "Nome da tarefa" in r.json()["detail"]
    # Failed imports must not touch the current data.
    assert client.get("/api/dashboard").json()["total"] == len(app_module.DEMO_TASKS)


def test_import_rejects_oversized_file(client, monkeypatch):
    monkeypatch.setattr(app_module, "MAX_UPLOAD_BYTES", 10)
    assert upload(client, b"x" * 11).status_code == 413


def test_reimport_same_day_replaces_snapshot(client):
    upload(client, make_excel(PLANNER_ROWS))
    upload(client, make_excel(PLANNER_ROWS[:1]))
    history = client.get("/api/history").json()
    assert len(history) == 1 and history[0]["total"] == 1


def test_csv_export_has_bom_and_semicolons(client):
    r = client.get("/api/export.csv")
    assert r.status_code == 200
    assert r.content.startswith(b"\xef\xbb\xbf")
    text = r.content.decode("utf-8-sig")
    header = text.splitlines()[0].split(";")
    assert header[:4] == ["task_id", "title", "bucket", "normalized_status"]
    assert "Concluído" in text


def test_v01_database_is_migrated(tmp_path, monkeypatch):
    """A database created by v0.1 (no is_demo columns) keeps working and tags its demo rows."""
    db_path = tmp_path / "old.db"
    conn = sqlite3.connect(db_path)
    conn.executescript(f"""
        CREATE TABLE tasks (task_id TEXT PRIMARY KEY, source_id TEXT, title TEXT NOT NULL, bucket TEXT,
            goal TEXT, status TEXT, priority TEXT, assignee TEXT, created_by TEXT, created_at TEXT,
            due_date TEXT, start_date TEXT, is_recurring TEXT, source_overdue TEXT, completed_at TEXT,
            completed_by TEXT, description TEXT, labels TEXT, notes TEXT, imported_at TEXT NOT NULL,
            snapshot_date TEXT NOT NULL);
        CREATE TABLE snapshots (snapshot_id INTEGER PRIMARY KEY AUTOINCREMENT, snapshot_date TEXT NOT NULL,
            task_id TEXT NOT NULL, title TEXT NOT NULL, status TEXT, priority TEXT, assignee TEXT,
            due_date TEXT, bucket TEXT, is_overdue INTEGER NOT NULL, completed INTEGER NOT NULL);
        CREATE TABLE imports (import_id INTEGER PRIMARY KEY AUTOINCREMENT, filename TEXT NOT NULL,
            imported_at TEXT NOT NULL, rows_read INTEGER NOT NULL, rows_loaded INTEGER NOT NULL,
            warnings TEXT NOT NULL);
        INSERT INTO tasks(task_id, title, status, imported_at, snapshot_date)
            VALUES ('DM-001', 'Demo', 'Em andamento', '2026-01-05T10:00:00', '2026-01-05');
        INSERT INTO snapshots(snapshot_date, task_id, title, is_overdue, completed)
            VALUES ('2026-01-05', 'DM-001', 'Demo', 0, 0);
        INSERT INTO imports(filename, imported_at, rows_read, rows_loaded, warnings)
            VALUES ('{app_module.DEMO_FILENAME}', '2026-01-05T10:00:00', 1, 1, '[]');
    """)
    conn.commit()
    conn.close()

    monkeypatch.setattr(app_module, "DB_PATH", db_path)
    from fastapi.testclient import TestClient
    with TestClient(app_module.app) as client:
        assert client.get("/api/dashboard").json()["is_demo"] is True
        upload(client, make_excel(PLANNER_ROWS))
        history = client.get("/api/history").json()
        assert [h["total"] for h in history] == [2]


def _web_built() -> bool:
    return (app_module.WEB_DIR / "index.html").is_file()


def test_report_is_one_self_contained_file(client):
    import pytest
    if not _web_built():
        pytest.skip("frontend not built (run npm run build in frontend/)")
    r = client.get("/api/report.html")
    assert r.status_code == 200
    assert r.headers["content-disposition"].startswith('attachment; filename="relatorio_devices_moveis_')
    html = r.text
    assert "window.__REPORT_DATA__" in html
    assert 'src="/assets/' not in html and 'href="/assets/' not in html  # nothing left to fetch
    assert "<style>" in html and '<script type="module">' in html
    assert "Validar correção de segurança" in html  # demo task embedded as data


def test_report_escapes_hostile_task_titles(client):
    import pytest
    if not _web_built():
        pytest.skip("frontend not built (run npm run build in frontend/)")
    hostile = "</script><script>alert(1)</script>"
    upload(client, make_excel([{"Identificação da tarefa": "x1", "Nome da tarefa": hostile}]))
    html = client.get("/api/report.html").text
    assert hostile not in html
    assert "\\u003c/script\\u003e\\u003cscript\\u003ealert(1)" in html
    # Exactly the two script tags we wrote (data + app) plus the theme snippet are closed.
    assert html.count("</script>") == 3


def test_report_without_build_explains_how_to_build(client, monkeypatch, tmp_path):
    monkeypatch.setattr(app_module, "WEB_DIR", tmp_path / "missing")
    r = client.get("/api/report.html")
    assert r.status_code == 503 and "npm run build" in r.text
