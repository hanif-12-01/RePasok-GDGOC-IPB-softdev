"""Satu perintah untuk banyak pesanan pada PostgreSQL nyata, dengan MODEL TIRUAN (MOCK).

API memakai role `repasok_api` dan pekerja memakai role `repasok_worker`, seperti di server.
"""

from __future__ import annotations

from datetime import date, timedelta

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.agent.ports import JobLease
from app.models.entities import AgentBatch, AgentJob, Order, Proposal, SimulationRun
from tests.integration.test_agent_sql_store import (  # noqa: F401 - fixture pekerja
    _now,
    _work,
    store,
    worker_engine,
    worker_url,
)

pytestmark = pytest.mark.integration

COMMAND = "Amankan semua toko yang terancam kehabisan, jangan libatkan Toko D"


@pytest.fixture
def distributor(login):
    return login("distributor")


def _command(user, instruction: str = COMMAND, key: str | None = None):
    return user.post("/batches", {"instruction": instruction}, key=key)


def _start(user, instruction: str = COMMAND) -> str:
    response = _command(user, instruction)
    assert response.status_code == 202, response.text
    return response.json()["batch_id"]


def _drain(store) -> None:  # noqa: F811
    for _ in range(12):
        if _work(store) is None:
            return
    raise AssertionError("antrean tidak habis")


def _batch(user, batch_id: str) -> dict:
    response = user.get(f"/batches/{batch_id}")
    assert response.status_code == 200, response.text
    return response.json()


def _pairs(engine) -> list[set[str]]:
    with Session(engine) as db:
        return [
            set(pair["order_ids"])
            for pair in db.scalars(
                select(SimulationRun.pair_ids).join(Proposal, Proposal.run_id == SimulationRun.id)
            )
        ]


def _slots(engine) -> dict[str, str]:
    with Session(engine) as db:
        return {o.id: o.slot_id for o in db.scalars(select(Order))}


def test_one_command_becomes_drafts_that_still_need_people(world, distributor, store):  # noqa: F811
    before = _slots(world)
    batch_id = _start(distributor)
    queued = _batch(distributor, batch_id)
    assert (queued["status"], queued["active"], queued["tasks"]) == ("QUEUED", True, [])

    _drain(store)

    body = _batch(distributor, batch_id)
    assert (body["status"], body["reason_code"], body["active"]) == (
        "COMPLETED", "SUBTASKS_QUEUED", False,
    )
    assert body["model_mode"] == "MOCK"
    assert [t["tool"] for t in body["tools"]] == ["plan_task", "scan_orders", "queue_subtasks"]
    assert body["plan"]["excluded_store_ids"] == ["store-d"]
    assert [(t["order_id"], t["status"], t["partner_order_id"]) for t in body["tasks"]] == [
        ("PO-A", "COMPLETED", "PO-B"),
        ("PO-G", "COMPLETED", "PO-C"),
        ("PO-F", "CLOSED", None),
    ]
    assert [t["proposal_state"] for t in body["tasks"]] == ["DRAFT", "DRAFT", None]
    used = [order_id for pair in _pairs(world) for order_id in pair]
    assert len(used) == len(set(used))
    flags = {o["order_id"]: (o["risk"], o["blocker"]) for o in body["orders"]}
    assert flags["PO-A"] == ("AT_RISK", None)
    assert flags["PO-F"] == ("AT_RISK_IF_LATE", None)
    assert flags["PO-D"] == ("SAFE", "EXCLUDED_BY_INSTRUCTION")
    # Perkiraan tanggal habis boleh dilihat distributor; jumlah stok tidak.
    first = body["orders"][0]
    assert set(first) == {
        "order_id", "store_id", "risk", "blocker", "runs_out_on", "short_days", "overfull_from", "safe_partner_count",
    }
    # A: 12 dus, butuh 4 per hari, tiba hari ke-6 -> kurang hari ke-4 sampai ke-6; D dikecualikan.
    order = next(o for o in distributor.get("/orders").json()["items"] if o["id"] == "PO-A")
    eta = date.fromisoformat(order["slot"]["eta_date"])
    assert first["runs_out_on"] == (eta - timedelta(days=2)).isoformat()
    assert (first["short_days"], first["safe_partner_count"]) == (3, 2)
    assert _slots(world) == before

    task = distributor.get(f"/analyses/{body['tasks'][0]['job_id']}").json()
    assert (task["batch_id"], task["instruction"]) == (batch_id, COMMAND)
    assert task["plan"]["excluded_store_ids"] == ["store-d"]
    assert distributor.get("/batches").json()["items"][0]["batch_id"] == batch_id


def test_a_draft_from_a_command_follows_the_normal_approval(world, login, distributor, store):  # noqa: F811
    batch_id = _start(distributor)
    _drain(store)
    proposal_id = _batch(distributor, batch_id)["tasks"][1]["proposal_id"]  # G dengan C

    published = distributor.post(f"/proposals/{proposal_id}/publish", {"revision": 1})
    assert published.status_code == 200, published.text
    for name in ("toko_g", "toko_c"):
        decided = login(name).post(
            f"/proposals/{proposal_id}/decisions", {"revision": 1, "choice": "APPROVE"}
        )
        assert decided.status_code == 200, decided.text
    done = distributor.post(f"/proposals/{proposal_id}/commit", {"revision": 1})
    assert done.status_code == 200, done.text
    assert _slots(world)["PO-G"] == "slot-c-demo"
    assert _slots(world)["PO-A"] == "slot-a-demo"  # draf lain tetap menunggu keputusan


def test_a_newer_stock_count_keeps_the_task_in_its_command(world, login, distributor, store):  # noqa: F811
    batch_id = _start(distributor)
    _drain(store)
    first = _batch(distributor, batch_id)["tasks"][0]

    updated = login("toko_a").post(
        "/stocks",
        {
            "sku": "SKU-DEMO-01", "available": 13, "capacity": 30, "daily_demand": 4,
            "unit": "unit", "measured_at": _now().isoformat(),
        },
    )
    assert updated.status_code == 201, updated.text
    _drain(store)

    task = _batch(distributor, batch_id)["tasks"][0]
    assert (task["seq"], task["order_id"]) == (first["seq"], "PO-A")
    assert task["job_id"] != first["job_id"]
    assert (task["status"], task["partner_order_id"], task["proposal_state"]) == (
        "COMPLETED", "PO-B", "DRAFT",
    )


def test_only_one_command_runs_and_it_can_be_stopped(world, distributor, store):  # noqa: F811
    first = _command(distributor, key="perintah")
    assert first.status_code == 202, first.text
    assert _command(distributor, key="perintah").json() == first.json()
    busy = _command(distributor)
    assert (busy.status_code, busy.json()["code"]) == (409, "BATCH_ACTIVE")

    batch_id = first.json()["batch_id"]
    _work(store)  # koordinator saja; tiga tugas masih mengantre
    stopped = distributor.post(f"/batches/{batch_id}/cancel")
    assert stopped.status_code == 200, stopped.text
    assert stopped.json()["active"] is False
    assert {t["status"] for t in stopped.json()["tasks"]} == {"CANCELLED"}
    assert _work(store) is None
    assert _command(distributor).status_code == 202


def test_a_command_stopped_before_it_is_planned_queues_nothing(world, distributor, store):  # noqa: F811
    batch_id = _start(distributor)
    assert distributor.post(f"/batches/{batch_id}/cancel").json()["status"] == "CANCELLED"
    assert _work(store) is None
    with Session(world) as db:
        assert db.scalar(select(func.count()).select_from(AgentJob)) == 0

    done_id = _start(distributor)
    _drain(store)
    refused = distributor.post(f"/batches/{done_id}/cancel")
    assert (refused.status_code, refused.json()["code"]) == (409, "BATCH_NOT_CANCELLABLE")


def test_commands_belong_to_one_distributor(world, login, distributor):
    batch_id = _start(distributor)
    other = login("distributor_lain")
    store_user = login("toko_a")

    assert other.get(f"/batches/{batch_id}").status_code == 404
    assert other.post(f"/batches/{batch_id}/cancel").status_code == 404
    assert other.get("/batches").json()["items"] == []
    assert store_user.get(f"/batches/{batch_id}").status_code == 403
    assert _command(store_user).status_code == 403
    assert distributor.post("/batches", {"instruction": "x" * 501}).status_code == 422


def test_commands_count_toward_the_hourly_limit(world, distributor, monkeypatch):
    monkeypatch.setattr("app.api.v1.analyses.MAX_ANALYSES_PER_HOUR", 1)
    assert distributor.post("/analyses", {"order_id": "PO-A", "goal": "g1"}).status_code == 202
    blocked = _command(distributor)
    assert (blocked.status_code, blocked.json()["code"]) == (429, "RATE_LIMITED")
    with Session(world) as db:
        assert db.scalar(select(func.count()).select_from(AgentBatch)) == 0


def test_the_database_hands_out_tasks_one_at_a_time(world, distributor, store):  # noqa: F811
    _start(distributor)
    _work(store)  # koordinator

    first = store.claim_job(_now(), 90, 1)
    assert first.order_id == "PO-A"
    assert store.claim_job(_now(), 90, 1) is None
    store.finish_job(JobLease(first.job_id, first.attempts), "CANCELLED", "CANCELLED_BY_USER")
    assert store.claim_job(_now(), 90, 1).order_id == "PO-G"


def test_a_greeting_is_answered_without_tasks(world, distributor, store):  # noqa: F811
    batch_id = _start(distributor, "hai")
    _drain(store)

    body = _batch(distributor, batch_id)
    assert (body["status"], body["reason_code"], body["active"]) == ("CLOSED", "NOT_A_COMMAND", False)
    assert [t["tool"] for t in body["tools"]] == ["plan_task"]
    assert body["tasks"] == [] and body["orders"] == []
    assert body["reply"].startswith("Halo!")
    with Session(world) as db:
        assert db.scalar(select(func.count()).select_from(AgentJob)) == 0


def test_discarding_drafts_frees_the_store_for_the_next_command(world, distributor, store):  # noqa: F811
    first = _start(distributor)
    _drain(store)
    drafts = [t["proposal_id"] for t in _batch(distributor, first)["tasks"] if t["proposal_id"]]
    for proposal_id in drafts:
        done = distributor.post(f"/proposals/{proposal_id}/discard", {"revision": 1})
        assert done.status_code == 200, done.text
    assert {t["proposal_state"] for t in _batch(distributor, first)["tasks"]} == {"DISCARDED", None}

    second = _start(distributor)
    _drain(store)
    tasks = _batch(distributor, second)["tasks"]
    assert [(t["order_id"], t["partner_order_id"], t["proposal_state"]) for t in tasks][:2] == [
        ("PO-A", "PO-B", "DRAFT"),
        ("PO-G", "PO-C", "DRAFT"),
    ]


def test_a_question_is_answered_from_the_scan_without_tasks(world, distributor, store):  # noqa: F811
    batch_id = _start(distributor, "kenapa Toko A terancam?")
    _drain(store)

    body = _batch(distributor, batch_id)
    assert (body["status"], body["reason_code"], body["active"]) == ("COMPLETED", "ANSWERED", False)
    assert [t["tool"] for t in body["tools"]] == ["plan_task", "scan_orders", "answer_user"]
    assert body["reply"].startswith("Toko A terancam") and body["tasks"] == []
    with Session(world) as db:
        assert db.scalar(select(func.count()).select_from(AgentJob)) == 0


def test_the_conversation_is_kept_and_follows_the_drafts(world, login, distributor, store):  # noqa: F811
    first = _start(distributor, "amankan Toko A")
    _drain(store)
    task = _batch(distributor, first)["tasks"][0]
    assert (task["proposal_state"], task["proposal_revision"]) == ("DRAFT", 1)

    def ask() -> str:
        batch_id = _start(distributor, "bagaimana hasilnya?")
        _drain(store)
        return _batch(distributor, batch_id)["reply"]

    assert "Toko A tukar dengan Toko B: draf menunggu ditinjau" in ask()
    discarded = distributor.post(f"/proposals/{task['proposal_id']}/discard", {"revision": 1})
    assert discarded.status_code == 200, discarded.text

    turns = distributor.get("/conversation").json()["items"]
    assert [t["instruction"] for t in turns] == ["amankan Toko A", "bagaimana hasilnya?"]
    assert turns[0]["tasks"][0]["proposal_state"] == "DISCARDED" and turns[0]["reply"] is None
    assert login("distributor_lain").get("/conversation").json()["items"] == []
    assert login("toko_a").get("/conversation").status_code == 403


def test_the_conversation_forgets_old_turns(world, distributor, store):  # noqa: F811
    old = _start(distributor, "amankan Toko A")
    _drain(store)
    with Session(world) as db, db.begin():
        db.get(AgentBatch, old).created_at = _now() - timedelta(hours=25)

    assert distributor.get("/conversation").json()["items"] == []
    batch_id = _start(distributor, "bagaimana hasilnya?")
    _drain(store)
    assert "Toko B" not in _batch(distributor, batch_id)["reply"]


def test_chat_threads_separate_context_and_keep_history(world, login, distributor, store):  # noqa: F811
    a = "475d9662-4069-4ddc-96ac-d5d078c63b59"
    b = "2bf23d55-cd12-45ec-be8e-0e20e97fc59d"

    def send(thread, message):
        response = distributor.post("/batches", {"thread_id": thread, "instruction": message})
        assert response.status_code == 202, response.text
        _drain(store)
        return _batch(distributor, response.json()["batch_id"])

    first = send(a, "amankan Toko A")
    assert "Toko B" not in send(b, "bagaimana hasilnya?")["reply"]
    assert "Toko A tukar dengan Toko B" in send(a, "bagaimana hasilnya?")["reply"]
    with Session(world) as db, db.begin():
        db.get(AgentBatch, first["batch_id"]).created_at = _now() - timedelta(hours=25)

    again = login("distributor")
    history = again.get("/conversations").json()["items"]
    assert [(item["thread_id"], item["count"]) for item in history] == [(a, 2), (b, 1)]
    assert history[0]["title"] == "amankan Toko A"
    path = f"/conversation?thread_id={a}"
    assert again.get(path).json()["items"][0]["batch_id"] == first["batch_id"]
    assert login("distributor_lain").get(path).json()["items"] == []
    assert login("toko_a").get("/conversations").status_code == 403

    # mengganti judul dan menghapus hanya menyentuh percakapan milik sendiri
    other = login("distributor_lain")
    assert other.post(f"/conversations/{b}/rename", {"title": "Diambil"}).status_code == 404
    assert other.post(f"/conversations/{b}/delete", {}).status_code == 404
    assert again.post(f"/conversations/{b}/rename", {"title": "   "}).status_code == 422
    assert again.post(f"/conversations/{b}/rename", {"title": " Cek hasil "}).status_code == 204
    titles = {item["thread_id"]: item["title"] for item in again.get("/conversations").json()["items"]}
    assert titles == {a: "amankan Toko A", b: "Cek hasil"}

    assert again.post(f"/conversations/{a}/delete", {}).status_code == 204
    assert [item["thread_id"] for item in again.get("/conversations").json()["items"]] == [b]
    assert again.get(path).json()["items"] == []
    assert again.post(f"/conversations/{a}/rename", {"title": "Kembali"}).status_code == 404
    late = again.post("/batches", {"thread_id": a, "instruction": "amankan Toko A"})
    assert (late.status_code, late.json()["code"]) == (409, "CHAT_DELETED")
    # perintahnya tetap ada karena menjadi asal usulan
    assert _batch(again, first["batch_id"])["instruction"] == "amankan Toko A"
