"""Jawaban agen di percakapan: teks model diperiksa server sebelum disimpan dan ditampilkan.

Model tidak pernah menerima angka stok, jadi angka stok atau harga dalam jawabannya pasti
karangan. Model juga tidak bisa menyetujui atau mengubah jadwal, jadi pernyataan seperti itu
hanya diterima untuk toko yang usulannya memang sudah sampai tahap itu.

Tanggal dalam jawaban harus pernah muncul pada data yang diterima model (`known_dates`), sehingga
tanggal karangan tidak sampai ke layar.

Pemeriksaan ini memakai pola kata: ia menahan kesalahan yang umum, bukan semua kemungkinan.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping
from datetime import date
from typing import Any

MAX_REPLY_CHARS = 900

GREETING = (
    "Halo! Saya membantu mengatur jadwal kiriman. Tanyakan toko mana yang terancam kehabisan "
    "barang, atau minta saya mencarikan jadwal aman untuk toko tertentu."
)

_MONTHS = (
    "Januari Februari Maret April Mei Juni Juli Agustus September Oktober November Desember"
).split()
_DAYS = ("Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu")

_REF = re.compile(r"\bPO-[A-Z]{1,2}\b")
_REF_ANY_CASE = re.compile(r"\bpo-[a-z]{1,2}\b", re.IGNORECASE)
_REF_WITH_NOUN = re.compile(r"\b(?:[Tt]oko\s+)?(PO-[A-Z]{1,2})\b")
_LINK = re.compile(r"https?://|www\.", re.IGNORECASE)
_INTERNAL_CODE = re.compile(r"\b[A-Z]+_[A-Z_]+\b")
# "26 Desember", "26 Des", dan "26 Agt".
_DATE = re.compile(
    rf"\b(\d{{1,2}})\s+({'|'.join(_MONTHS)}|{'|'.join(m[:3] for m in _MONTHS)}|Agt)\b", re.IGNORECASE
)
_HARMLESS_NUMBER = re.compile(
    rf"\b\d{{1,2}} hari\b|{_DATE.pattern}(?: \d{{4}})?", re.IGNORECASE
)
_AMOUNT = re.compile(
    r"\d+(?:[.,]\d+)?\s*(?:%|(?:unit|dus|pcs|karton|kardus|buah|barang|persen|kg|botol)\b)"
    r"|\brp\.?\s*\d"
    r"|\bstok\b[^.,;:!?\d]{0,30}\d"
    r"|\bkapasitas\w*\b[^.,;:!?\d]{0,20}\d+\b(?!\s*toko)"
    r"|\b(?:peluang|probabilitas)\w*\b[^.;:!?\d]{0,20}\d",
    re.IGNORECASE,
)
_DONE = r"\b(?:sudah|telah|berhasil|barusan|baru saja)\s+(?:[\w-]+\s+){0,3}?"
_APPROVED = re.compile(rf"{_DONE}(?:setuju|disetujui|menyetujui)\b", re.IGNORECASE)
_CHANGED = re.compile(
    rf"{_DONE}(?:sah|disahkan|mengesahkan|diterapkan|menerapkan|ditukar|bertukar|menukar|diubah"
    r"|berubah|mengubah|dipindah|dipindahkan|memindahkan|diganti|mengganti)\b"
    r"|\b(?:sudah|telah|berhasil)\s+(?:saya|kami|aku)\s+"
    r"(?:setujui|sahkan|terapkan|tukar|ubah|pindahkan|ganti)\b",
    re.IGNORECASE,
)
_NOT_A_CLAIM = re.compile(
    r"\b(?:tidak|belum|bukan|tak|tanpa|setelah|bila|jika|kalau|apabila|sampai|sebelum)\b",
    re.IGNORECASE,
)


class ReplyRejected(ValueError):
    """`str(exc)` = kode penolakan yang dikirim balik ke model."""


def store_label(store_id: str) -> str:
    """Sama dengan `formatStore` di web: "store-a" menjadi "Toko A"."""
    match = re.fullmatch(r"store-([a-z])", store_id)
    return f"Toko {match.group(1).upper()}" if match else store_id


def dates_in(text: str) -> frozenset[tuple[int, str]]:
    """Tanggal yang disebut dalam teks, sebagai (hari, tiga huruf awal bulan)."""
    return frozenset(
        (int(day), "agu" if month.lower() == "agt" else month[:3].lower())
        for day, month in _DATE.findall(text)
    )


def date_label(value: date) -> str:
    return f"{_DAYS[value.weekday()]} {value.day} {_MONTHS[value.month - 1]}"


def joined(names: Iterable[str]) -> str:
    items = list(dict.fromkeys(names))
    return items[0] if len(items) == 1 else f"{', '.join(items[:-1])} dan {items[-1]}"


def _claims(pattern: re.Pattern[str], sentence: str, allowed: frozenset[str]) -> bool:
    """Benar bila kalimat menyatakan sesuatu sudah terjadi tanpa dasar."""
    for match in pattern.finditer(sentence):
        if _NOT_A_CLAIM.search(sentence[max(0, match.start() - 30) : match.end()]):
            continue
        refs = set(_REF.findall(sentence))
        if not refs or not refs <= allowed:
            return True
    return False


def clean_reply(
    text: str,
    stores: Mapping[str, str],
    *,
    approved: frozenset[str] = frozenset(),
    committed: frozenset[str] = frozenset(),
    known_dates: frozenset[tuple[int, str]] | None = None,
) -> str:
    """Teks siap tampil. `stores`: kode samaran -> store_id; `approved` dan `committed` berisi kode
    samaran. `known_dates` None = tanggal tidak diperiksa."""
    lines = (
        re.sub(r"^(?:[-•]|\d+[.)])\s+", "", re.sub(r"\s+", " ", line).strip())
        for line in re.sub(r"[*`#<>]", "", text).splitlines()
    )
    cleaned = "\n".join(line for line in lines if line)
    cleaned = _REF_ANY_CASE.sub(lambda m: m.group(0).upper(), cleaned)
    if not cleaned:
        raise ReplyRejected("REPLY_EMPTY")
    if any(ref not in stores for ref in _REF.findall(cleaned)):
        raise ReplyRejected("UNKNOWN_ORDER_REF")
    if _LINK.search(cleaned) or _INTERNAL_CODE.search(cleaned):
        raise ReplyRejected("REPLY_INTERNAL_TEXT")
    if _AMOUNT.search(_HARMLESS_NUMBER.sub("", cleaned)):
        raise ReplyRejected("REPLY_UNKNOWN_NUMBER")
    if known_dates is not None and not dates_in(cleaned) <= known_dates:
        raise ReplyRejected("REPLY_UNKNOWN_DATE")
    for sentence in re.split(r"(?<=[.!?])\s+", cleaned):
        if _claims(_APPROVED, sentence, approved | committed) or _claims(
            _CHANGED, sentence, committed
        ):
            raise ReplyRejected("REPLY_FALSE_CLAIM")
    cleaned = _REF_WITH_NOUN.sub(lambda m: store_label(stores[m.group(1)]), cleaned)
    if len(cleaned) > MAX_REPLY_CHARS:
        head = cleaned[: MAX_REPLY_CHARS - 1]
        end = max(head.rfind(mark) for mark in ".!?")
        cleaned = head[: end + 1] if end > 0 else f"{head.rstrip()}…"
    return cleaned


def scan_summary(entries: list[dict[str, Any]]) -> str:
    """Ringkasan buatan aplikasi, dipakai bila jawaban model tetap tidak lolos pemeriksaan."""
    if not entries:
        return "Belum ada pesanan aktif yang bisa diperiksa."

    def name(entry: dict[str, Any]) -> str:
        out = entry.get("runs_out_on") if entry["risk"] == "AT_RISK" else None
        label = store_label(entry["store_id"])
        return f"{label} (habis {date_label(date.fromisoformat(out))})" if out else label

    def names(risk: str) -> str | None:
        found = [name(e) for e in entries if e["risk"] == risk]
        return joined(found) if found else None

    parts = []
    if at_risk := names("AT_RISK"):
        parts.append(f"Terancam kehabisan barang dalam 7 hari ke depan: {at_risk}.")
    if if_late := names("AT_RISK_IF_LATE"):
        parts.append(f"Terancam bila kirimannya telat sehari: {if_late}.")
    if not parts:
        parts.append("Tidak ada toko yang terancam kehabisan barang dalam 7 hari ke depan.")
    if unusable := names("DATA_UNUSABLE"):
        parts.append(f"Data stoknya belum bisa dipakai: {unusable}.")
    full = [store_label(e["store_id"]) for e in entries if e.get("overfull_from")]
    if full:
        parts.append(f"Gudangnya akan kepenuhan saat kiriman tiba: {joined(full)}.")
    return " ".join(parts)
