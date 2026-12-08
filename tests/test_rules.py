from datetime import date

import pandas as pd
import pytest

from app import (
    clean,
    compute_dashboard,
    effective_status,
    fallback_id,
    is_completed,
    is_overdue,
    map_columns,
    normalize_priority,
    normalize_status,
    parse_date,
)

REF = date(2026, 3, 10)


@pytest.mark.parametrize("raw, expected", [
    ("Concluída", "Concluído"),
    ("Completed", "Concluído"),
    ("Em andamento", "Em andamento"),
    ("In progress", "Em andamento"),
    ("Não iniciado", "Não iniciado"),
    ("Not started", "Não iniciado"),
    ("Bloqueado", "Bloqueado"),
    ("Impedido", "Bloqueado"),
    ("", "Não definido"),
    (None, "Não definido"),
    ("Aguardando cliente", "Aguardando cliente"),
])
def test_normalize_status(raw, expected):
    assert normalize_status(raw) == expected


@pytest.mark.parametrize("raw, expected", [
    ("Urgente", "Urgente"),
    ("Importante", "Importante"),
    ("Alta", "Importante"),
    ("media", "Média"),
    ("Low", "Baixa"),
    ("", ""),
    ("Crítica", "Crítica"),
])
def test_normalize_priority(raw, expected):
    assert normalize_priority(raw) == expected


def test_blocked_label_overrides_progress_unless_completed():
    assert effective_status("Em andamento", "Cliente; Bloqueado") == "Bloqueado"
    assert effective_status("Não iniciado", "impedimento externo") == "Bloqueado"
    assert effective_status("Concluída", "Bloqueado") == "Concluído"
    assert effective_status("Em andamento", "Bloqueado", completed_at="2026-03-01") == "Concluído"
    assert effective_status("Em andamento", "Cliente") == "Em andamento"


def test_completed_by_status_or_completion_date():
    assert is_completed("Concluída")
    assert is_completed("Em andamento", "2026-03-01")
    assert not is_completed("Em andamento", "")


@pytest.mark.parametrize("status, due, completed_at, expected", [
    ("Em andamento", "2026-03-09", "", True),
    ("Em andamento", "2026-03-10", "", False),   # due today is not late yet
    ("Em andamento", "2026-03-11", "", False),
    ("Concluída", "2026-03-01", "", False),
    ("Em andamento", "2026-03-01", "2026-03-02", False),
    ("Em andamento", "", "", False),
    ("Em andamento", "lixo", "", False),
])
def test_is_overdue(status, due, completed_at, expected):
    assert is_overdue(status, due, completed_at, REF) is expected


@pytest.mark.parametrize("raw, expected", [
    ("2026-03-05", "2026-03-05"),
    ("2026-03-05T14:00:00", "2026-03-05"),
    ("05/03/2026", "2026-03-05"),           # Brazilian day-first
    (pd.Timestamp("2026-03-05 10:00"), "2026-03-05"),
    (date(2026, 3, 5), "2026-03-05"),
    (float("nan"), ""),
    (pd.NaT, ""),
    (None, ""),
    ("não é data", ""),
])
def test_parse_date(raw, expected):
    assert parse_date(raw) == expected


def test_clean_handles_missing_and_whitespace():
    assert clean(None) == ""
    assert clean(float("nan")) == ""
    assert clean("  texto  ") == "texto"
    assert clean(3) == "3"


def test_map_columns_accepts_planner_and_mock_headers():
    real = map_columns(["Identificação da tarefa", "Nome da tarefa", "Nome do Bucket", "Progresso", "Descrição"])
    assert real["bucket"] == "Nome do Bucket"
    assert real["status"] == "Progresso"
    assert real["description"] == "Descrição"

    mock = map_columns(["nome da tarefa", "Categoria", "Status",
                        "Descrição fictícia para ambiente de testes e homologação."])
    assert mock["title"] == "nome da tarefa"  # case-insensitive
    assert mock["bucket"] == "Categoria"
    assert mock["description"].startswith("Descrição fictícia")


def test_fallback_id_ignores_assignee_changes():
    a = fallback_id("Tarefa", "Ana", "2026-01-01", "Testes")
    assert a == fallback_id("Tarefa", "Ana", "2026-01-01", "Testes")
    assert a.startswith("AUTO-")
    assert a != fallback_id("Tarefa renomeada", "Ana", "2026-01-01", "Testes")


def _task(**kw):
    base = {"task_id": "T", "title": "t", "status": "Em andamento", "priority": "", "labels": "",
            "due_date": "", "completed_at": "", "bucket": "", "assignee": ""}
    return {**base, **kw}


def test_compute_dashboard_kpis_and_attention_order():
    rows = [
        _task(task_id="done", status="Concluída", priority="Baixa", due_date="2026-03-01"),
        _task(task_id="late-low", priority="Baixa", due_date="2026-03-01"),
        _task(task_id="late-imp", priority="Importante", due_date="2026-03-05"),
        _task(task_id="blocked", priority="Urgente", labels="Bloqueado", due_date="2026-04-30"),
        _task(task_id="soon", priority="Média", due_date="2026-03-15"),
        _task(task_id="far", priority="Alta", due_date="2026-05-01"),
    ]
    d = compute_dashboard(rows, REF)
    assert d["total"] == 6
    assert d["completed"] == 1
    assert d["active"] == 5
    assert d["completion_pct"] == 17
    assert d["overdue"] == 2
    assert d["blocked"] == 1
    assert d["due_soon"] == 1
    assert d["status_counts"]["Bloqueado"] == 1
    # Overdue first (by priority), then blocked, then due soon.
    assert [r["task_id"] for r in d["attention"]] == ["late-imp", "late-low", "blocked", "soon"]
    # "Alta" is folded into "Importante"; priorities come back in Planner order.
    assert list(d["priorities"]) == ["Urgente", "Importante", "Média", "Baixa"]
    assert d["priorities"]["Importante"] == 2


def test_compute_dashboard_empty():
    d = compute_dashboard([], REF)
    assert d["total"] == 0 and d["completion_pct"] == 0 and d["attention"] == []
