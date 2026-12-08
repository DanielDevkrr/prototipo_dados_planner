import io
import sys
from pathlib import Path

import pandas as pd
import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import app as app_module  # noqa: E402


@pytest.fixture
def client(tmp_path, monkeypatch):
    """A TestClient backed by a fresh SQLite file per test (seeded with demo data)."""
    monkeypatch.setattr(app_module, "DB_PATH", tmp_path / "test.db")
    with TestClient(app_module.app) as c:
        yield c


def make_excel(rows: list[dict], sheet: str = "Tarefas") -> bytes:
    buf = io.BytesIO()
    pd.DataFrame(rows).to_excel(buf, sheet_name=sheet, index=False)
    return buf.getvalue()


def upload(client: TestClient, content: bytes, filename: str = "plano.xlsx"):
    mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    return client.post("/api/import", files={"file": (filename, content, mime)})
