"""Masuk dengan Google: memeriksa token, mendaftar, dan persetujuan admin gudang.

Google hanya membuktikan siapa orangnya. Peran tetap ditentukan server: admin gudang menautkan
akun yang disetujui ke akun toko yang sudah ada.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping
from typing import Any

from google.auth import exceptions as google_exceptions
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.api.errors import ApiError
from app.models.entities import AuditEvent, AuthSession, GoogleAccount, Membership
from app.services.auth import SessionActor
from app.services.common import new_id, utc_now

# (credential, client_id) -> isi token yang sudah diverifikasi.
GoogleVerifier = Callable[[str, str], Mapping[str, Any]]


def verify_google_credential(credential: str, client_id: str) -> Mapping[str, Any]:
    """Periksa tanda tangan, penerbit, tujuan (`aud`), dan masa berlaku ID token Google."""
    try:
        return id_token.verify_oauth2_token(
            credential, google_requests.Request(), client_id, clock_skew_in_seconds=10
        )
    except google_exceptions.TransportError as error:
        raise ApiError(503, "GOOGLE_UNAVAILABLE", "Google belum bisa dihubungi. Coba lagi.") from error
    except (ValueError, google_exceptions.GoogleAuthError) as error:
        raise ApiError(401, "INVALID_GOOGLE_TOKEN", "Bukti masuk dari Google tidak sah.") from error


def gmail_identity(claims: Mapping[str, Any]) -> tuple[str, str, str | None]:
    """Kembalikan (sub, email, nama); hanya alamat Gmail yang sudah diverifikasi Google."""
    email = str(claims.get("email", "")).strip().lower()
    if claims.get("email_verified") is not True or not email.endswith("@gmail.com") or len(email) > 254:
        raise ApiError(403, "GMAIL_REQUIRED", "Gunakan akun Gmail (alamat berakhiran @gmail.com).")
    name = str(claims.get("name") or "").replace("\x00", "").strip()[:128]
    return str(claims["sub"]), email, name or None


def find_by_sub(db: Session, google_sub: str) -> GoogleAccount | None:
    return db.scalars(select(GoogleAccount).where(GoogleAccount.google_sub == google_sub)).first()


def request_access(db: Session, google_sub: str, email: str, full_name: str | None) -> None:
    """Catat pendaftaran sebagai menunggu. Pendaftaran yang pernah ditolak diajukan ulang."""
    # Pendaftar menjadi toko, jadi tujuannya satu-satunya distributor yang punya akun toko.
    distributors = db.scalars(
        select(Membership.distributor_id).where(Membership.role == "STORE").distinct()
    ).all()
    if len(distributors) != 1:
        raise ApiError(403, "REGISTRATION_CLOSED", "Pendaftaran belum dibuka.")
    db.execute(
        insert(GoogleAccount)
        .values(
            id=new_id("gacc"),
            google_sub=google_sub,
            email=email,
            full_name=full_name,
            distributor_id=distributors[0],
            status="PENDING",
            created_at=utc_now(),
        )
        # Klik ganda atau dua tab tidak membuat dua baris; yang sudah disetujui tidak diturunkan.
        .on_conflict_do_update(
            index_elements=["google_sub"],
            set_={"status": "PENDING", "email": email, "full_name": full_name, "created_at": utc_now()},
            where=GoogleAccount.status == "REJECTED",
        )
    )


def _owned(db: Session, actor: SessionActor, account_id: str) -> GoogleAccount:
    account = db.scalars(
        select(GoogleAccount).where(GoogleAccount.id == account_id).with_for_update()
    ).first()
    if account is None or account.distributor_id != actor.distributor_id:
        raise ApiError(404, "NOT_FOUND", "Pendaftar tidak ditemukan.")
    return account


def _audit(
    db: Session, actor: SessionActor, trace_id: str, action: str, account: GoogleAccount, before: str
) -> None:
    db.add(
        AuditEvent(
            id=new_id("audit"),
            trace_id=trace_id,
            actor_id=actor.user_id,
            action=action,
            subject=account.id,
            before={"status": before},
            after={"status": account.status, "store_id": account.store_id},
            occurred_at=utc_now(),
        )
    )


def approve(db: Session, actor: SessionActor, account_id: str, store_id: str, trace_id: str) -> GoogleAccount:
    account = _owned(db, actor, account_id)
    if account.status != "PENDING":
        raise ApiError(409, "ALREADY_DECIDED", "Pendaftar ini sudah diputuskan. Muat ulang halaman.")
    member = db.scalars(
        select(Membership)
        .where(
            Membership.distributor_id == actor.distributor_id,
            Membership.role == "STORE",
            Membership.store_id == store_id,
        )
        .order_by(Membership.id)
        .limit(1)
    ).first()
    if member is None:
        raise ApiError(422, "UNKNOWN_STORE", "Toko tidak dikenal.")
    account.status = "APPROVED"
    account.store_id = store_id
    account.user_id = member.user_id
    account.decided_at = utc_now()
    account.decided_by = actor.user_id
    _audit(db, actor, trace_id, "google_account.approve", account, "PENDING")
    db.flush()
    return account


def reject(db: Session, actor: SessionActor, account_id: str, trace_id: str) -> GoogleAccount:
    """Tolak pendaftar, atau cabut akses yang sudah diberikan."""
    account = _owned(db, actor, account_id)
    if account.status == "REJECTED":
        raise ApiError(409, "ALREADY_DECIDED", "Pendaftar ini sudah diputuskan. Muat ulang halaman.")
    before = account.status
    if account.user_id:
        # Sesi dipakai bersama per akun toko, jadi semuanya diakhiri agar pencabutan langsung berlaku.
        db.execute(delete(AuthSession).where(AuthSession.user_id == account.user_id))
    account.status = "REJECTED"
    account.store_id = None
    account.user_id = None
    account.decided_at = utc_now()
    account.decided_by = actor.user_id
    _audit(db, actor, trace_id, "google_account.reject", account, before)
    db.flush()
    return account
