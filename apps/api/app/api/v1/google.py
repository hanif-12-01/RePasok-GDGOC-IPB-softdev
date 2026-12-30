"""Masuk dengan Google dan persetujuan pendaftar.

`/auth/google` tidak memerlukan CSRF: isinya JSON dan hanya berlaku dengan ID token Google yang
ditujukan ke aplikasi ini. Keputusan admin gudang memakai CSRF dan Idempotency-Key.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import distributor_read, distributor_write, require_idempotency_key
from app.api.errors import ApiError, new_trace_id
from app.api.v1.auth import start_session
from app.config import get_settings
from app.db import get_api_session
from app.models.entities import GoogleAccount, Membership
from app.schemas.contracts import (
    GoogleAccountApproveRequest,
    GoogleAccountItem,
    GoogleAccountListResponse,
    GoogleAuthRequest,
    GoogleAuthResponse,
    GoogleConfigResponse,
)
from app.services import google_accounts
from app.services.auth import SessionActor
from app.services.idempotency_store import run_idempotent

router = APIRouter()


def google_verifier() -> google_accounts.GoogleVerifier:
    """Dipisah sebagai dependency supaya tes tidak perlu menghubungi Google."""
    return google_accounts.verify_google_credential


@router.get("/auth/google", response_model=GoogleConfigResponse, summary="Apakah masuk dengan Google aktif")
def google_config():
    client_id = get_settings().google_client_id
    return GoogleConfigResponse(enabled=client_id is not None, client_id=client_id)


@router.post("/auth/google", response_model=GoogleAuthResponse, summary="Masuk atau daftar dengan Google")
def google_auth(
    payload: GoogleAuthRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_api_session),
    verify: google_accounts.GoogleVerifier = Depends(google_verifier),
):
    client_id = get_settings().google_client_id
    if client_id is None:
        raise ApiError(503, "GOOGLE_DISABLED", "Masuk dengan Google belum diaktifkan.")
    google_sub, email, full_name = google_accounts.gmail_identity(verify(payload.credential, client_id))

    account = google_accounts.find_by_sub(db, google_sub)
    if account is None or account.status == "REJECTED":
        if payload.intent == "login":
            if account is None:
                raise ApiError(404, "ACCOUNT_NOT_REGISTERED", "Akun Gmail ini belum terdaftar. Daftar dulu.")
            raise ApiError(403, "ACCOUNT_REJECTED", "Akses akun ini ditolak admin gudang.")
        google_accounts.request_access(db, google_sub, email, full_name)
        db.commit()
        return GoogleAuthResponse(status="PENDING", email=email)
    if account.status == "PENDING":
        return GoogleAuthResponse(status="PENDING", email=email)

    member = db.scalars(
        select(Membership).where(Membership.user_id == account.user_id).order_by(Membership.id).limit(1)
    ).first()
    if member is None:
        raise ApiError(403, "ACCOUNT_REJECTED", "Akun toko untuk email ini sudah tidak ada.")
    return GoogleAuthResponse(status="SIGNED_IN", email=email, session=start_session(db, request, response, member))


def _item(account: GoogleAccount) -> GoogleAccountItem:
    return GoogleAccountItem.model_validate(account, from_attributes=True)


@router.get(
    "/google-accounts", response_model=GoogleAccountListResponse, summary="Pendaftar Google yang menunggu atau aktif"
)
def list_accounts(actor: SessionActor = Depends(distributor_read), db: Session = Depends(get_api_session)):
    rows = db.scalars(
        select(GoogleAccount)
        .where(GoogleAccount.distributor_id == actor.distributor_id, GoogleAccount.status != "REJECTED")
        .order_by(GoogleAccount.status.desc(), GoogleAccount.created_at)  # PENDING lebih dulu
        .limit(100)
    ).all()
    return GoogleAccountListResponse(items=[_item(row) for row in rows])


@router.post("/google-accounts/{account_id}/approve", response_model=GoogleAccountItem, summary="Setujui pendaftar")
def approve_account(
    account_id: str,
    payload: GoogleAccountApproveRequest,
    request: Request,
    actor: SessionActor = Depends(distributor_write),
    idempotency_key: str = Depends(require_idempotency_key),
    db: Session = Depends(get_api_session),
):
    trace_id = getattr(request.state, "trace_id", None) or new_trace_id()
    return run_idempotent(
        db,
        actor_id=actor.user_id,
        operation="google_accounts.approve",
        key=idempotency_key,
        payload={"account_id": account_id, **payload.model_dump()},
        status_code=200,
        action=lambda: _item(google_accounts.approve(db, actor, account_id, payload.store_id, trace_id)),
    )


@router.post("/google-accounts/{account_id}/reject", response_model=GoogleAccountItem, summary="Tolak atau cabut")
def reject_account(
    account_id: str,
    request: Request,
    actor: SessionActor = Depends(distributor_write),
    idempotency_key: str = Depends(require_idempotency_key),
    db: Session = Depends(get_api_session),
):
    trace_id = getattr(request.state, "trace_id", None) or new_trace_id()
    return run_idempotent(
        db,
        actor_id=actor.user_id,
        operation="google_accounts.reject",
        key=idempotency_key,
        payload={"account_id": account_id},
        status_code=200,
        action=lambda: _item(google_accounts.reject(db, actor, account_id, trace_id)),
    )
