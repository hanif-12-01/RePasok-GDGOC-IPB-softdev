"""Perkiraan untuk percakapan: tanggal habis, pasangan aman, dan hitungan "bagaimana kalau".

Angka harapan dihitung tangan dari `STORES` (stok, kapasitas, kebutuhan harian, hari tiba), dengan
hari ke-1 = Rabu 23 Desember 2026, kiriman 20 dus, dan kiriman masuk setelah penjualan hari itu.
Contoh Toko A: 12 dus, butuh 4 per hari, tiba hari ke-6 -> kurang pada hari ke-4, 5, dan 6.
"""

from __future__ import annotations

import json
from dataclasses import replace

import pytest

from app.agent import constants as c
from app.agent.coordinator import BatchExecutor, order_refs, queueable_refs, scan
from app.agent.outlook import check_delay, check_swap
from app.agent.reply import ReplyRejected, clean_reply, dates_in

from tests.unit.test_agent_chat import ASK, SCAN, STORES as REPLY_STORES, say
from tests.unit.test_agent_coordinator import ORDER, STORES, batch_store, drain, run_command, tasks
from tests.unit.test_agent_executor import NOW_UTC, PolicyMockModel, ScriptedMockModel


def load(store):
    data = store.load_batch("dist-1", NOW_UTC)
    return data, order_refs(data)


def swap(store, first: str, second: str) -> dict:
    data, refs = load(store)
    return check_swap(data, (first, second), (refs[first], refs[second]), NOW_UTC)


def delay(store, ref: str, days: int) -> dict:
    data, refs = load(store)
    return check_delay(data, ref, refs[ref], days, NOW_UTC)


def test_the_scan_says_when_stock_runs_out_and_who_can_help():
    data, _ = load(batch_store())
    found = {
        e["store_id"][-1]: (e["risk"], e["runs_out_on"], e["short_days"], e["safe_partner_ids"])
        for e in scan(data, frozenset(), NOW_UTC)
    }
    helpers = [ORDER["b"], ORDER["c"], ORDER["d"]]
    assert found["a"] == ("AT_RISK", "2026-12-26", 3, helpers)
    assert found["g"] == ("AT_RISK", "2026-12-26", 3, helpers)
    # F hanya kurang bila telat sehari: 8 - 3 - 3 = 2, hari ke-3 butuh 3.
    assert found["f"] == ("AT_RISK_IF_LATE", "2026-12-25", 1, [])
    for safe in "bcde":
        assert found[safe] == ("SAFE", None, None, [])


def test_the_scan_warns_when_a_warehouse_will_overflow():
    data, refs = load(batch_store())
    entries = scan(data, frozenset(), NOW_UTC)
    # B: 30 - 2 - 2 + 20 = 46 dus pada hari ke-2, daya tampung 40. C 44, D 42, E 42; A, F, G muat.
    assert {e["store_id"][-1]: e["overfull_from"] for e in entries} == {
        "a": None, "b": "2026-12-24", "c": "2026-12-24", "d": "2026-12-24", "e": "2026-12-24", "f": None, "g": None,
    }
    # Telat sehari: B 44 dus tetap lebih; E 37 dus muat.
    assert delay(batch_store(), "PO-B", 1)["warehouse_overfull_from"] == "Jumat 25 Desember"
    assert delay(batch_store(), "PO-E", 1)["warehouse_overfull_from"] is None
    # Setelah ditukar dengan A, gudang B tidak lagi kepenuhan.
    assert not any(s["warehouse_overfull"] for s in swap(batch_store(), "PO-A", "PO-B")["after_swap"])


def test_an_exactly_full_warehouse_is_not_a_warning():
    store = batch_store()
    for available, expected in ((24, None), (25, "2026-12-24")):  # 24 - 4 + 20 = 40, tepat daya tampung
        store.set_stock("store-b", "SKU-XYZ", available=available, capacity=40, daily_demand=2, measured_at=NOW_UTC)
        data, _ = load(store)
        entry = next(e for e in scan(data, frozenset(), NOW_UTC) if e["order_id"] == ORDER["b"])
        assert entry["overfull_from"] == expected


def test_stores_left_out_of_a_command_are_named_only_when_they_tie():
    def note_for(text, prepare=lambda store: None):
        store = batch_store()
        prepare(store)
        store.create_batch("batch-1", text, NOW_UTC)
        drain(store, PolicyMockModel())
        return store.get_batch("batch-1").plan.get("note")

    tied = "Toko G sama gawat dengan Toko A, tetapi belum dikerjakan dalam permintaan ini."
    assert note_for("amankan Toko A saja") == tied
    assert note_for("cari toko yang paling gawat lalu amankan satu toko itu saja") == tied
    assert note_for("amankan semua toko yang terancam") is None
    assert note_for("amankan Toko F saja") is None
    # Toko yang dilarang dilibatkan tidak ditawarkan lagi.
    assert note_for("amankan semua toko, jangan libatkan Toko G") is None

    def worse_g(store):
        store.set_stock("store-g", "SKU-XYZ", available=8, capacity=30, daily_demand=4, measured_at=NOW_UTC)

    assert note_for("amankan Toko A saja", worse_g) is None


def test_warehouse_questions_are_answered_without_making_tasks():
    store = batch_store()
    batch, _ = say(store, "q1", "gudang toko mana yang akan kepenuhan?")
    assert "Toko B mulai Kamis 24 Desember" in batch.plan["reply"] and "Toko A" not in batch.plan["reply"]
    batch, _ = say(store, "q2", "jadi toko mana yang tidak perlu saya khawatirkan, dan mana yang harus diawasi?")
    assert "Gudang yang akan kepenuhan: Toko B" in batch.plan["reply"]
    assert not store.jobs
    for bad in ("Kapasitas PO-B hanya 40.", "Gudang PO-B berisi 46 dus."):
        with pytest.raises(ReplyRejected, match="REPLY_UNKNOWN_NUMBER"):
            clean_reply(bad, REPLY_STORES)
    assert clean_reply("Gudang 4 toko akan melebihi kapasitas.", REPLY_STORES)


def test_safe_partners_match_what_the_real_analysis_tests():
    store = batch_store()
    run_command(store, "amankan Toko A")
    passed = {
        order_id
        for run in store.runs.values()
        if run.swap_class == "PASS"
        for order_id in (run.order_a_id, run.order_b_id)
    } - {ORDER["a"]}
    data, _ = load(batch_store())
    entry = next(e for e in scan(data, frozenset(), NOW_UTC) if e["order_id"] == ORDER["a"])
    assert set(entry["safe_partner_ids"]) == passed


def test_the_more_urgent_store_comes_first_even_when_its_delivery_is_later():
    store = batch_store()
    store.set_stock("store-g", "SKU-XYZ", available=8, capacity=30, daily_demand=4, measured_at=NOW_UTC)
    data, refs = load(store)
    assert queueable_refs(scan(data, frozenset(), NOW_UTC), refs)[:2] == ["PO-G", "PO-A"]


def test_partners_with_an_open_proposal_or_an_earlier_refusal_are_not_offered():
    store = batch_store()
    store.rejected_pairs.add(frozenset({ORDER["a"], ORDER["b"]}))
    data, _ = load(store)
    data = replace(data, open_proposal_order_ids=frozenset({ORDER["c"]}))
    by_id = {e["order_id"]: e for e in scan(data, frozenset(), NOW_UTC)}
    assert by_id[ORDER["a"]]["safe_partner_ids"] == [ORDER["d"]]
    assert by_id[ORDER["g"]]["safe_partner_ids"] == [ORDER["b"], ORDER["d"]]


def test_what_if_two_stores_swap():
    store = batch_store()
    good = swap(store, "PO-A", "PO-C")
    assert (good["result"], good["can_draft_now"]) == ("SAFE", True)
    assert [s["arrival_after_swap"] for s in good["after_swap"]] == ["Kamis 24 Desember", "Senin 28 Desember"]

    # E: 32 dus, butuh 5 -> cukup sampai hari ke-6; bila tiba hari ke-7 kurang pada hari itu.
    late = swap(store, "PO-A", "PO-E")
    assert (late["result"], late["can_draft_now"]) == ("SAFE_ONLY_IF_ON_TIME", False)
    assert late["after_swap"][1]["runs_out_on"] is None
    assert late["after_swap"][1]["runs_out_if_one_day_late"] == "Selasa 29 Desember"

    # F: 8 dus, butuh 3 -> kurang mulai hari ke-3 bila kirimannya pindah ke hari ke-6.
    bad = swap(store, "PO-A", "PO-F")
    assert bad["result"] == "NOT_SAFE" and bad["after_swap"][1]["runs_out_on"] == "Jumat 25 Desember"

    same_day = swap(store, "PO-A", "PO-G")
    assert same_day["result"] == "NOT_POSSIBLE" and "hari yang sama" in same_day["reasons"][0]
    assert swap(store, "PO-A", "PO-A")["result"] == "NOT_POSSIBLE"


def test_a_swap_can_still_be_judged_while_another_draft_is_open():
    store = batch_store()
    say(store, "batch-1", "amankan Toko A")
    result = swap(store, "PO-A", "PO-C")
    assert (result["result"], result["can_draft_now"]) == ("SAFE", False)
    assert "belum selesai" in result["reasons"][0]


def test_what_if_a_delivery_is_late():
    store = batch_store()
    assert delay(store, "PO-F", 1)["runs_out_on"] == "Jumat 25 Desember"
    assert delay(store, "PO-B", 3)["result"] == "SAFE"
    assert delay(store, "PO-B", 3)["arrival_if_late"] == "Minggu 27 Desember"
    assert delay(store, "PO-A", 2)["result"] == "NOT_POSSIBLE"  # hari ke-8, di luar 7 hari


def test_what_if_needs_usable_stock():
    store = batch_store()
    store.stocks.pop(("store-b", "SKU-XYZ"))
    assert swap(store, "PO-A", "PO-B")["result"] == "NOT_POSSIBLE"
    assert delay(store, "PO-B", 1)["result"] == "NOT_POSSIBLE"


def test_the_model_never_receives_stock_quantities():
    store = batch_store()
    store.create_batch("batch-1", "bandingkan semua toko", NOW_UTC)
    batch = store.claim_batch(NOW_UTC, c.WORKER_LEASE_SECONDS, 1)
    agent = BatchExecutor(store, batch, model_mode="MOCK", now=lambda: NOW_UTC)
    agent.execute(*ASK)
    seen = [
        agent.execute(*SCAN),
        agent.execute("check_swap", {"order_ref": "PO-A", "partner_ref": "PO-E"}),
        agent.execute("check_delay", {"order_ref": "PO-F", "days": 1}),  # angka juga diterima
    ]
    assert seen[2]["result"] == "NOT_SAFE"
    keys: set[str] = set()

    def walk(value):
        if isinstance(value, dict):
            keys.update(value)
            [walk(v) for v in value.values()]
        elif isinstance(value, list):
            [walk(v) for v in value]

    walk(seen)
    assert not keys & {"available", "capacity", "daily_demand", "total_shortage", "ending_stock", "peak_excess"}
    text = json.dumps(seen)
    assert "store-" not in text and "ORD-" not in text
    # Angka yang tersisa hanya tanggal, nomor hari, lama kekurangan, dan batas tugas.
    assert STORES["e"][0] == 32 and "32" not in text


def test_only_four_checks_then_the_agent_must_answer():
    check = ("check_swap", {"order_ref": "PO-A", "partner_ref": "PO-B"})
    model = ScriptedMockModel(ASK, SCAN, *[check] * 5, ("answer_user", {"text": "PO-A aman bila ditukar."}))
    store = batch_store()
    batch, _ = run_command(store, "kalau Toko A ditukar dengan Toko B?", model=model)
    assert [r.get("error") for r in model.results[2:7]] == [None] * 4 + ["TOOL_NOT_ALLOWED_IN_STAGE"]
    assert batch.plan["reply"] == "Toko A aman bila ditukar." and not store.jobs and not store.drafts


def test_checks_are_refused_for_commands_and_unknown_stores():
    check = ("check_swap", {"order_ref": "PO-A", "partner_ref": "PO-Z"})
    model = ScriptedMockModel(ASK, SCAN, check, ("check_delay", {"order_ref": "PO-A", "days": "9"}), ("answer_user", {"text": "Tidak ada."}))
    run_command(batch_store(), "kalau Toko A ditukar dengan Toko Z?", model=model)
    assert [r.get("error") for r in model.results[2:4]] == ["UNKNOWN_ORDER_REF", "INVALID_ARGUMENTS"]

    model = ScriptedMockModel(
        ("plan_task", {"intent": "ARRANGE_SCHEDULE"}), SCAN, check, ("queue_subtasks", {"order_refs": []})
    )
    run_command(batch_store(), "amankan Toko A", model=model)
    assert model.results[2]["error"] == "TOOL_NOT_ALLOWED_IN_STAGE"


def test_a_made_up_date_is_rejected():
    model = ScriptedMockModel(
        ASK,
        SCAN,
        ("answer_user", {"text": "PO-A habis 27 Desember."}),
        ("answer_user", {"text": "PO-A habis 26 Des, kirimannya tiba 28 Desember."}),
    )
    batch, _ = run_command(batch_store(), "kapan Toko A habis?", model=model)
    assert model.results[2]["error"] == "REPLY_UNKNOWN_DATE"
    assert batch.plan["reply"] == "Toko A habis 26 Des, kirimannya tiba 28 Desember."

    assert dates_in("1 Agustus, 2 Agt, 3 Mei") == {(1, "agu"), (2, "agu"), (3, "mei")}
    with pytest.raises(ReplyRejected, match="REPLY_UNKNOWN_DATE"):
        clean_reply("PO-A habis 2 Januari.", REPLY_STORES, known_dates=frozenset())


def test_a_command_can_carry_an_explanation_but_not_a_false_one():
    def order(note):
        return ScriptedMockModel(
            ("plan_task", {"intent": "ARRANGE_SCHEDULE"}),
            SCAN,
            ("queue_subtasks", {"order_refs": ["PO-A"], "note": note}),
        )

    for note, shown in (
        ("PO-A saya dahulukan karena habis 26 Desember.", "Toko A saya dahulukan karena habis 26 Desember."),
        ("Jadwal PO-A sudah saya tukar.", None),
        ("", None),
        ("PO-A dan PO-G sama gawat; saya mulai dari PO-A.", "Toko A dan Toko G sama gawat; saya mulai dari Toko A."),
    ):
        store = batch_store()
        store.create_batch("batch-1", "amankan yang paling gawat", NOW_UTC)
        agent = BatchExecutor(
            store, store.claim_batch(NOW_UTC, 90, 1), model_mode="MOCK", now=lambda: NOW_UTC
        )
        for name, args in order(note).turns:
            agent.execute(name, args)
        batch = store.get_batch("batch-1")
        # A dan G sama gawat. Bila model tidak menyebut G, server yang menambahkannya.
        if "Toko G" not in (shown or ""):
            shown = f"{shown or ''}\nToko G sama gawat dengan Toko A, tetapi belum dikerjakan dalam permintaan ini.".strip()
        assert batch.result_code == "SUBTASKS_QUEUED" and batch.plan["note"] == shown
        assert [job.order_id for job in store.jobs.values()] == [ORDER["a"]]


def test_complex_questions_are_answered_from_the_numbers():
    """Model tiruan; yang diuji adalah data dan alat yang tersedia, bukan kepintaran Gemini."""
    store = batch_store()
    batch, _ = say(store, "q1", "menurut kamu toko mana yang sebaiknya kita amankan menurut probabilitasmu?")
    for part in ("habis Sabtu 26 Desember", "kurang 3 hari", "sama gawat", "tidak ada angka peluang"):
        assert part in batch.plan["reply"]

    batch, model = say(store, "q2", "kalau Toko A ditukar dengan Toko C atau Toko F, aman tidak?")
    assert model.calls.count("check_swap") == 2
    assert "Toko A dan Toko C bertukar, keduanya aman" in batch.plan["reply"]
    assert "Menukar Toko A dan Toko F tidak aman" in batch.plan["reply"]

    batch, model = say(store, "q3", "kalau kiriman Toko B telat 2 hari gimana?")
    assert "check_delay" in model.calls and "26 Desember dan barangnya tetap cukup" in batch.plan["reply"]

    # Dua kalimat ini dulu dikira perintah oleh model tiruan.
    batch, _ = say(store, "q4", "kapan barang Toko G habis, kurang berapa hari, dan siapa yang aman diajak tukar?")
    for part in ("habis Sabtu 26 Desember", "3 hari", "Toko B, Toko C, Toko D"):
        assert part in batch.plan["reply"]
    batch, _ = say(store, "q5", "kalau kiriman Toko F telat 1 hari dan kiriman Toko E telat 2 hari, siapa yang kehabisan?")
    assert "Toko F telat 1 hari, tibanya Jumat 25 Desember dan barangnya habis" in batch.plan["reply"]
    assert "Toko E telat 2 hari, tibanya Sabtu 26 Desember dan barangnya tetap cukup" in batch.plan["reply"]
    assert not store.jobs and not store.drafts and tasks(store) == []
