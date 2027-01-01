"""Perkiraan untuk percakapan: kapan barang habis, pasangan tukar yang aman, dan "bagaimana kalau".

Semua hitungan memakai simulasi dan syarat yang sama dengan analisis (`executor.ToolExecutor`),
tetapi hanya membaca: tidak ada draf, tugas, atau jadwal yang berubah. Jumlah stok tidak pernah
masuk ke hasil; yang keluar hanya tanggal, jumlah hari, dan kesimpulan.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from app.agent.executor import INACTIVE_ORDER_STATUSES, _stock_issue
from app.agent.ports import BatchData, OrderBundle
from app.agent.reply import date_label
from app.domain.eligibility import HORIZON_DAYS, MAX_DELAY_DAYS, check_pair_eligibility
from app.domain.simulation import eta_date_to_day_index, simulate_pair, simulate_store_horizon
from app.domain.types import SwapClass

_VERDICTS = {
    SwapClass.PASS: "SAFE",
    SwapClass.FRAGILE: "SAFE_ONLY_IF_ON_TIME",
    SwapClass.FAIL: "NOT_SAFE",
}
# Kalimat untuk model, supaya alasan tidak ditebak dari nama kode.
_REASON_WORDS = {
    "SAME_ORDER": "itu pesanan yang sama",
    "SAME_STORE": "kedua pesanan milik toko yang sama",
    "SKU_MISMATCH": "barangnya berbeda",
    "UNIT_MISMATCH": "satuan barangnya berbeda",
    "QTY_MISMATCH": "jumlah kirimannya berbeda",
    "SERVICE_MISMATCH": "layanan kirimnya berbeda",
    "COST_MISMATCH": "biaya kirimnya berbeda",
    "ROUTE_MISMATCH": "rute kirimnya berbeda",
    "SAME_ETA_DATE": "keduanya tiba pada hari yang sama, jadi menukar tidak mengubah apa pun",
    "STORE_NOT_OPTED_IN": "ada toko yang belum bersedia ikut tukar jadwal",
    "PAID_ORDER_NEEDS_POLICY": "ada pesanan yang sudah dibayar",
    "ORDER_LOCKED_OR_LABELED": "ada pesanan yang sudah dilabeli atau dimuat",
    "CUTOFF_PASSED": "batas waktu mengubah jadwal sudah lewat",
    "OUT_OF_HORIZON": "kirimannya di luar 7 hari yang bisa dihitung",
    "OUTSIDE_STORE_A_WINDOW": "tanggal barunya di luar rentang yang bisa diterima toko",
    "OUTSIDE_STORE_B_WINDOW": "tanggal barunya di luar rentang yang bisa diterima toko",
    "MULTIPLE_DELIVERIES_FOR_STORE_SKU": "ada toko yang punya lebih dari satu kiriman barang ini",
    "STOCK_UNUSABLE": "data stok salah satu toko perlu diperbarui dulu",
    "HAS_OPEN_PROPOSAL": "salah satu pesanan masih punya usulan yang belum selesai",
    "PREVIOUSLY_REJECTED": "pasangan ini pernah ditolak toko untuk jadwal yang sama",
}


@dataclass(frozen=True)
class Shortage:
    """Kekurangan barang satu toko dalam 7 hari. `first_day` None = tidak pernah kurang."""

    first_day: int | None
    days: int


def base_date(data: BatchData, now_utc: datetime) -> date:
    return now_utc.astimezone(ZoneInfo(data.timezone_name)).date()


def shortage(bundle: OrderBundle, delivery_day: int) -> Shortage:
    assert bundle.stock is not None
    result = simulate_store_horizon(bundle.stock, delivery_day, bundle.order.qty)
    short = [day.day_index for day in result.days if day.shortage > 0]
    return Shortage(short[0] if short else None, len(short))


def overfull_from(bundle: OrderBundle, delivery_day: int) -> int | None:
    """Hari pertama isi gudang toko melebihi daya tampungnya, atau None."""
    assert bundle.stock is not None
    result = simulate_store_horizon(bundle.stock, delivery_day, bundle.order.qty)
    return next((day.day_index for day in result.days if day.excess_over_capacity > 0), None)


def _on(start: date, day: int | None) -> str | None:
    return None if day is None else date_label(start + timedelta(days=day - 1))


def active_orders(data: BatchData) -> list[OrderBundle]:
    return sorted(
        (b for b in data.orders if b.order.status.upper() not in INACTIVE_ORDER_STATUSES),
        key=lambda b: b.order.order_id,
    )


def _pair_problems(
    data: BatchData, first: OrderBundle, second: OrderBundle, now_utc: datetime
) -> tuple[list[str], list[str]]:
    """(alasan pasangan ini tidak mungkin, alasan drafnya belum bisa dibuat sekarang)."""
    deliveries = Counter((b.order.store_id, b.order.sku) for b in active_orders(data))
    never = list(
        check_pair_eligibility(
            first.order,
            first.slot,
            second.order,
            second.slot,
            base_date(data, now_utc),
            now_utc=now_utc,
        ).reason_codes
    )
    pair = (first, second)
    if any(deliveries[(b.order.store_id, b.order.sku)] > 1 for b in pair):
        never.append("MULTIPLE_DELIVERIES_FOR_STORE_SKU")
    if any(_stock_issue(b, now_utc) for b in pair):
        never.append("STOCK_UNUSABLE")
    not_now = []
    if any(b.on_hold or b.order.order_id in data.open_proposal_order_ids for b in pair):
        not_now.append("HAS_OPEN_PROPOSAL")
    if frozenset(b.order.order_id for b in pair) in data.rejected_pairs:
        not_now.append("PREVIOUSLY_REJECTED")
    return never, not_now


def _simulate(data: BatchData, first: OrderBundle, second: OrderBundle, now_utc: datetime):
    assert first.stock is not None and second.stock is not None
    return simulate_pair(
        first.order,
        first.slot,
        first.stock,
        second.order,
        second.slot,
        second.stock,
        base_date(data, now_utc),
        "chat",  # hasil ini tidak disimpan, jadi tidak butuh versi
        "chat",
    )


def safe_partners(data: BatchData, bundle: OrderBundle, now_utc: datetime) -> list[str]:
    """ID pesanan yang bila ditukar dengan `bundle` aman untuk kedua toko, juga bila telat sehari."""
    found = []
    for other in active_orders(data):
        if other.order.order_id == bundle.order.order_id:
            continue
        never, not_now = _pair_problems(data, bundle, other, now_utc)
        if never or not_now:
            continue
        if _simulate(data, bundle, other, now_utc).swap_class == SwapClass.PASS:
            found.append(other.order.order_id)
    return found


def _words(codes: Iterable[str]) -> list[str]:
    return list(dict.fromkeys(_REASON_WORDS.get(code, "syarat kirimannya tidak cocok") for code in codes))


def check_swap(
    data: BatchData,
    refs: tuple[str, str],
    pair: tuple[OrderBundle, OrderBundle],
    now_utc: datetime,
) -> dict[str, Any]:
    """Bagaimana kalau dua pesanan ini bertukar jadwal? Tidak menyimpan apa pun."""
    first, second = pair
    never, not_now = _pair_problems(data, first, second, now_utc)
    if never:
        return {"result": "NOT_POSSIBLE", "reasons": _words(never), "schedule_changed": False}
    result = _simulate(data, first, second, now_utc)
    verdict = _VERDICTS[result.swap_class]
    if result.reason_code == "NO_BASELINE_RISK":
        verdict = "NOT_NEEDED"
    start = base_date(data, now_utc)
    stores = []
    for ref, bundle, new_slot in ((refs[0], first, second.slot), (refs[1], second, first.slot)):
        day = eta_date_to_day_index(new_slot.eta_date, start)
        stores.append(
            {
                "order_ref": ref,
                "arrival_now": date_label(bundle.slot.eta_date),
                "arrival_after_swap": date_label(new_slot.eta_date),
                "runs_out_on": _on(start, shortage(bundle, day).first_day),
                "runs_out_if_one_day_late": _on(start, shortage(bundle, day + MAX_DELAY_DAYS).first_day),
                "warehouse_overfull": any(
                    overfull_from(bundle, d) is not None for d in (day, day + MAX_DELAY_DAYS)
                ),
            }
        )
    return {
        "result": verdict,
        "after_swap": stores,
        "can_draft_now": not not_now and verdict == "SAFE",
        "reasons": _words(not_now),
        "schedule_changed": False,
    }


def check_delay(
    data: BatchData, ref: str, bundle: OrderBundle, days: int, now_utc: datetime
) -> dict[str, Any]:
    """Bagaimana kalau kiriman satu toko telat beberapa hari? Tidak menyimpan apa pun."""
    start = base_date(data, now_utc)
    day = eta_date_to_day_index(bundle.slot.eta_date, start)
    if _stock_issue(bundle, now_utc):
        return {"result": "NOT_POSSIBLE", "reasons": _words(["STOCK_UNUSABLE"])}
    if day < 1 or day + days > HORIZON_DAYS:
        return {"result": "NOT_POSSIBLE", "reasons": _words(["OUT_OF_HORIZON"])}
    late = shortage(bundle, day + days)
    return {
        "result": "SAFE" if late.first_day is None else "NOT_SAFE",
        "order_ref": ref,
        "arrival_now": date_label(bundle.slot.eta_date),
        "arrival_if_late": _on(start, day + days),
        "runs_out_on": _on(start, late.first_day),
        "short_days": late.days,
        "warehouse_overfull_from": _on(start, overfull_from(bundle, day + days)),
        "schedule_changed": False,
    }
