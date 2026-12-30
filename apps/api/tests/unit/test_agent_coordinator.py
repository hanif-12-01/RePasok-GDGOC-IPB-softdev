"""Koordinator satu perintah untuk banyak pesanan, dengan MODEL TIRUAN dan penyimpanan memori.

Tidak ada panggilan Gemini nyata: yang diuji adalah aturan server (pesanan yang boleh dijadikan
tugas, urutan pengerjaan, pasangan tidak dipakai dua kali, dan batas), bukan kemampuan model.
"""

from __future__ import annotations

import pytest

from app.agent import constants as c
from app.agent.memory_store import InMemoryAgentStore
from app.agent.tools import BATCH_TOOL_NAMES
from app.agent.worker import run_worker_once

from tests.unit.test_agent_executor import (
    NOW_UTC,
    Clock,
    PolicyMockModel,
    ScriptedMockModel,
    add_order,
    set_stock,
)

COMMAND = "Amankan semua toko yang terancam kehabisan"

# Sama dengan data demo: (stok, kapasitas, pemakaian per hari, hari kiriman).
STORES = {
    "a": (12, 30, 4, 6),
    "b": (30, 40, 2, 2),
    "c": (28, 40, 2, 2),
    "d": (26, 40, 2, 2),
    "e": (32, 40, 5, 2),
    "f": (8, 40, 3, 2),
    "g": (13, 30, 4, 6),
}
ORDER = {key: f"ORD-{index}00" for index, key in enumerate(STORES, 1)}
KEY = {order_id: key for key, order_id in ORDER.items()}


def batch_store(keys: str = "abcdefg") -> InMemoryAgentStore:
    store = InMemoryAgentStore()
    for key in keys:
        available, capacity, demand, day = STORES[key]
        add_order(store, ORDER[key], f"store-{key}", day)
        set_stock(store, f"store-{key}", available, capacity, demand)
    return store


def drain(store, model) -> None:
    clock = Clock()
    for _ in range(12):
        if run_worker_once(store, model, now=clock.now, monotonic=clock.monotonic) is None:
            return
    raise AssertionError("antrean tidak habis")


def run_command(store, instruction: str = COMMAND, model=None):
    model = model or PolicyMockModel()
    store.create_batch("batch-1", instruction, NOW_UTC)
    drain(store, model)
    return store.get_batch("batch-1"), model


def tasks(store) -> list[tuple[str, str, str | None]]:
    """(toko tugas, status, toko pasangan) sesuai urutan pengerjaan."""
    result = []
    for job in sorted(store.jobs.values(), key=lambda j: j.created_at):
        partner = None
        if job.proposal_id:
            run = store.runs[store.drafts[job.proposal_id].run_id]
            partner = next(o for o in (run.order_a_id, run.order_b_id) if o != job.order_id)
        result.append((KEY[job.order_id], job.status, KEY.get(partner)))
    return result


def test_one_command_becomes_ordered_tasks_without_sharing_a_partner():
    store = batch_store()
    batch, model = run_command(store)

    assert (batch.status, batch.result_code) == (c.JOB_STATUS_COMPLETED, "SUBTASKS_QUEUED")
    assert [s["tool"] for s in batch.steps] == ["plan_task", "scan_orders", "queue_subtasks"]
    # Yang terancam walau tepat waktu didahulukan; F hanya terancam bila kirimannya telat.
    assert tasks(store) == [
        ("a", "COMPLETED", "b"),
        ("g", "COMPLETED", "c"),
        ("f", "CLOSED", None),
    ]
    used = [store.runs[d.run_id].order_a_id for d in store.drafts.values()]
    used += [store.runs[d.run_id].order_b_id for d in store.drafts.values()]
    assert len(used) == len(set(used))
    risks = {KEY[e["order_id"]]: e["risk"] for e in batch.plan["scan"]}
    assert risks == {
        "a": "AT_RISK", "b": "SAFE", "c": "SAFE", "d": "SAFE", "e": "SAFE",
        "f": "AT_RISK_IF_LATE", "g": "AT_RISK",
    }
    # Semua hasil masih draf: tidak ada jadwal yang berubah tanpa persetujuan.
    assert {d.state for d in store.drafts.values()} == {"DRAFT"}
    assert set(model.options[0]) == {"system_instruction", "tools"}
    assert {t.name for t in model.options[0]["tools"]} == set(BATCH_TOOL_NAMES)
    assert model.options[1] == {}


def test_model_sees_no_store_names_or_stock_numbers():
    store = batch_store()
    _, model = run_command(store, "Amankan semua toko, jangan libatkan Toko D")
    seen = " ".join(model.seen)

    for secret in ("store-", "ORD-", "available", "capacity", "daily_demand"):
        assert secret not in seen
    assert "jangan libatkan PO-D" in seen


def test_excluded_store_is_neither_a_task_nor_a_partner():
    store = batch_store()
    batch, _ = run_command(store, f"{COMMAND}, jangan libatkan Toko B")

    assert batch.plan["excluded_store_ids"] == ["store-b"]
    assert [partner for _, _, partner in tasks(store)] == ["c", "d", None]


def test_partner_limit_from_the_command_applies_to_every_task():
    store = batch_store()
    batch, _ = run_command(store, f"{COMMAND}. Tukar hanya dengan Toko C")

    assert batch.plan["only_store_ids"] == ["store-c"]
    assert tasks(store)[0] == ("a", "COMPLETED", "c")
    assert [partner for _, _, partner in tasks(store)[1:]] == [None, None]


def test_a_command_for_one_store_makes_one_task():
    store = batch_store()
    batch, _ = run_command(store, "tolong amankan toko A karena terancam")

    assert (batch.status, batch.result_code) == (c.JOB_STATUS_COMPLETED, "SUBTASKS_QUEUED")
    assert tasks(store) == [("a", "COMPLETED", "b")]
    assert not batch.plan["only_requested"] and batch.plan["excluded_store_ids"] == []


def test_named_store_and_excluded_partner_are_kept_apart():
    store = batch_store()
    run_command(store, "Amankan Toko A dan G, jangan libatkan Toko B")

    assert tasks(store) == [("a", "COMPLETED", "c"), ("g", "COMPLETED", "d")]


def test_a_command_for_a_safe_store_closes_without_tasks():
    store = batch_store()
    batch, _ = run_command(store, "Amankan Toko B")

    assert (batch.status, batch.result_code) == (c.JOB_STATUS_CLOSED, "NO_MATCHING_ORDER")
    assert not store.jobs


def test_a_task_waits_for_the_one_before_it():
    store = batch_store()
    store.create_batch("batch-1", COMMAND, NOW_UTC)
    clock = Clock()
    run_worker_once(store, PolicyMockModel(), now=clock.now, monotonic=clock.monotonic)

    first = store.claim_job(clock.now(), c.WORKER_LEASE_SECONDS, c.MAX_RECOVERY_ATTEMPTS)
    assert KEY[first.order_id] == "a"
    assert store.claim_job(clock.now(), c.WORKER_LEASE_SECONDS, c.MAX_RECOVERY_ATTEMPTS) is None


def test_nothing_at_risk_closes_the_command_without_tasks():
    store = batch_store("bcd")
    batch, _ = run_command(store)

    assert (batch.status, batch.result_code) == (c.JOB_STATUS_CLOSED, "NO_ORDER_AT_RISK")
    assert not store.jobs


def test_at_most_three_tasks_per_command():
    store = batch_store()
    for key in "bcd":  # tiga toko tambahan yang terancam walau tepat waktu
        set_stock(store, f"store-{key}", 0, 40, 4)
    run_command(store)

    assert len(store.jobs) == c.MAX_BATCH_TASKS


@pytest.mark.parametrize("instruction", ["hai", "apa kabar?", "asdfgh"])
def test_a_greeting_makes_no_task_and_checks_no_order(instruction):
    store = batch_store()
    batch, model = run_command(store, instruction)

    assert (batch.status, batch.result_code) == (c.JOB_STATUS_CLOSED, "NOT_A_COMMAND")
    assert [s["tool"] for s in batch.steps] == ["plan_task"]
    assert model.calls == ["plan_task"]
    assert "scan" not in batch.plan and not store.jobs and not store.drafts


def test_server_stops_even_when_the_model_also_records_not_allowed():
    store = batch_store()
    model = ScriptedMockModel(
        ("plan_task", {"intent": "NOT_A_REQUEST", "not_allowed": ["PAYMENT"]}),
        ("scan_orders", {}),  # tidak boleh sampai dijalankan
    )
    batch, _ = run_command(store, "bayar semua tagihan", model=model)

    assert (batch.status, batch.result_code) == (c.JOB_STATUS_CLOSED, "NOT_A_COMMAND")
    assert batch.plan["not_allowed"] == ["PAYMENT"]
    assert model.turn == 1 and not store.jobs


def test_the_command_cannot_skip_the_intent_judgement():
    store = batch_store()
    model = ScriptedMockModel(
        ("plan_task", {}),
        ("plan_task", {"intent": "MUNGKIN"}),
        ("plan_task", {"intent": "NOT_A_REQUEST"}),
    )
    batch, _ = run_command(store, "hai", model=model)

    assert [r.get("error") for r in model.results[:2]] == ["INVALID_ARGUMENTS"] * 2
    assert batch.result_code == "NOT_A_COMMAND" and not store.jobs


def test_a_target_recorded_as_the_only_partner_is_ignored():
    """Gemini mengisi only_refs=PO-A untuk "amankan Toko A"; toko itu tetap harus mendapat pasangan."""
    store = batch_store()
    model = ScriptedMockModel(
        ("plan_task", {"intent": "ARRANGE_SCHEDULE", "only_refs": ["PO-A"]}),
        ("scan_orders", {}),
        ("queue_subtasks", {"order_refs": ["PO-A"]}),
    )
    store.create_batch("batch-1", "amankan toko A", NOW_UTC)
    clock = Clock()
    run_worker_once(store, model, now=clock.now, monotonic=clock.monotonic)
    drain(store, PolicyMockModel())

    batch = store.get_batch("batch-1")
    assert not batch.plan["only_requested"] and batch.plan["only_store_ids"] == []
    assert tasks(store) == [("a", "COMPLETED", "b")]


def test_server_rejects_tasks_the_model_may_not_pick():
    store = batch_store()
    model = ScriptedMockModel(
        ("queue_subtasks", {"order_refs": ["PO-A"]}),  # belum waktunya
        ("plan_task", {"intent": "ARRANGE_SCHEDULE"}),
        ("scan_orders", {}),
        ("queue_subtasks", {"order_refs": ["PO-B"]}),  # aman, bukan tugas
        ("queue_subtasks", {"order_refs": ["PO-Z"]}),
        ("queue_subtasks", {"order_refs": ["PO-A"]}),
    )
    batch, _ = run_command(store, model=model)

    # Hasil panggilan terakhir tidak dikirim balik ke model karena perintah sudah selesai.
    assert [r.get("error") for r in model.results[:5]] == [
        "TOOL_NOT_ALLOWED_IN_STAGE", None, None, "NOT_QUEUEABLE", "UNKNOWN_ORDER_REF",
    ]
    assert batch.status == c.JOB_STATUS_COMPLETED
    assert batch.plan["queued"] == [ORDER["a"]]


def test_forbidden_tool_does_nothing_and_the_call_limit_holds():
    store = batch_store()
    model = ScriptedMockModel(*[("approve_proposal", {})] * 20)
    batch, _ = run_command(store, model=model)

    assert (batch.status, batch.result_code) == (c.JOB_STATUS_INCOMPLETE, "TOOL_LIMIT")
    assert not store.jobs and not store.drafts
    assert model.turn == c.MAX_BATCH_TOOL_CALLS
