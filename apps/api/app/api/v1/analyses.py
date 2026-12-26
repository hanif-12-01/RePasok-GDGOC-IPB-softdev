"""Endpoint analisis agen: `POST /analyses`, `GET /analyses/{id}`, `POST /analyses/{id}/cancel`.

API hanya mengantrekan, membaca, dan membatalkan tugas; pekerja (`app/agent`) yang memprosesnya.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.agent.constants import DEFAULT_GOALS
from app.agent.tools import ALLOWED_TOOL_NAMES
from app.api.deps import distributor_read, distributor_write, require_idempotency_key
from app.api.errors import ApiError, new_trace_id, not_found, rate_limited
from app.db import get_api_session
from app.models.entities import (
    AgentBatch,
    AgentEvent,
    AgentJob,
    InputRequest,
    Order,
    Proposal,
    Slot,
)
from app.schemas.contracts import (
    AnalysisCreateRequest,
    AnalysisCreateResponse,
    AnalysisPlan,
    AnalysisStatusResponse,
    PendingInput,
    ToolEvent,
)
from app.services.analysis_jobs import ACTIVE_STATUSES, enqueue_analysis
from app.services.auth import SessionActor
from app.services.data_changes import SUPERSEDED_CODE
from app.services.idempotency_store import run_idempotent
from app.services.views import as_utc

router = APIRouter()

# Tiap tugas memakai kuota model. Tugas ulang otomatis ikut dihitung, tetapi tidak pernah ditolak.
MAX_ANALYSES_PER_HOUR = 30


def _find_job(db: Session, actor: SessionActor, job_id: str, *, lock: bool = False) -> AgentJob:
    query = (
        select(AgentJob)
        .join(Order, AgentJob.order_id == Order.id)
        .join(Slot, Order.slot_id == Slot.id)
        .where(AgentJob.id == job_id, Slot.distributor_id == actor.distributor_id)
    )
    if lock:
        query = query.with_for_update(of=AgentJob)
    job = db.scalars(query).first()
    if job is None:
        raise not_found()
    return job


def _replacement_job_id(db: Session, job: AgentJob, proposal_state: str | None) -> str | None:
    if job.result_code != SUPERSEDED_CODE and proposal_state != "STALE":
        return None
    return db.scalar(
        select(AgentJob.id)
        .where(
            AgentJob.order_id == job.order_id,
            AgentJob.goal == job.goal,
            AgentJob.id != job.id,
            AgentJob.created_at >= job.created_at,
        )
        .order_by(AgentJob.created_at.desc(), AgentJob.id)
        .limit(1)
    )


def _status(db: Session, job: AgentJob) -> AnalysisStatusResponse:
    events = db.scalars(
        select(AgentEvent).where(AgentEvent.job_id == job.id).order_by(AgentEvent.seq)
    ).all()
    proposal_state = None
    batch = db.get(AgentBatch, job.batch_id) if job.batch_id else None
    if job.proposal_id:
        proposal_state = db.scalar(select(Proposal.state).where(Proposal.id == job.proposal_id))
    return AnalysisStatusResponse(
        job_id=job.id,
        order_id=job.order_id,
        status=job.status,
        # Tahap diambil dari peristiwa terakhir; daftar alat hanya memuat alat agen
        # (baris internal `worker`/`model_call` tidak ditampilkan).
        stage=events[-1].stage if events else None,
        tools=[
            ToolEvent(
                seq=event.seq,
                tool=event.tool,
                result_code=event.result_code,
                occurred_at=as_utc(event.occurred_at),
            )
            for event in events
            if event.tool in ALLOWED_TOOL_NAMES
        ],
        reason_code=job.result_code,
        proposal_id=job.proposal_id,
        proposal_state=proposal_state,
        replacement_job_id=_replacement_job_id(db, job, proposal_state),
        model_mode=next(
            (mode for e in reversed(events) if (mode := e.payload_redacted.get("model_mode"))), None
        ),
        pending_inputs=[
            PendingInput(store_id=request.store_id, reason_code=request.reason_code)
            for request in db.scalars(
                select(InputRequest)
                .where(InputRequest.job_id == job.id, InputRequest.answered_at.is_(None))
                .order_by(InputRequest.store_id)
            )
            if job.status == "WAITING_INPUT"
        ],
        batch_id=job.batch_id,
        # Tugas bagian dari perintah menampilkan perintah dan batasan milik perintahnya.
        instruction=batch.instruction
        if batch
        else (None if job.goal in DEFAULT_GOALS else job.goal),
        plan=AnalysisPlan.model_validate(batch.plan)
        if batch and batch.plan
        else next(
            (
                AnalysisPlan.model_validate(event.payload_redacted)
                for event in reversed(events)
                if event.tool == "plan_task" and event.result_code == "OK"
            ),
            None,
        ),
    )


def enforce_hourly_limit(db: Session, distributor_id: str, now: datetime) -> None:
    """Analisis dan perintah dalam satu jam terakhir, termasuk yang baru dibuat."""
    window = timedelta(hours=1)
    jobs, oldest_job = db.execute(
        select(func.count(), func.min(AgentJob.created_at))
        .select_from(AgentJob)
        .join(Order, AgentJob.order_id == Order.id)
        .join(Slot, Order.slot_id == Slot.id)
        .where(Slot.distributor_id == distributor_id, AgentJob.created_at > now - window)
    ).one()
    batches, oldest_batch = db.execute(
        select(func.count(), func.min(AgentBatch.created_at))
        .select_from(AgentBatch)
        .where(AgentBatch.distributor_id == distributor_id, AgentBatch.created_at > now - window)
    ).one()
    if jobs + batches <= MAX_ANALYSES_PER_HOUR:
        return
    oldest = min(value for value in (oldest_job, oldest_batch) if value is not None)
    wait = int((as_utc(oldest) + window - now).total_seconds()) + 1
    raise rate_limited(
        f"Batas {MAX_ANALYSES_PER_HOUR} analisis per jam tercapai. "
        f"Coba lagi dalam {wait // 60 + 1} menit.",
        wait,
    )


def _enqueue(
    db: Session, actor: SessionActor, payload: AnalysisCreateRequest, trace_id: str
) -> AnalysisCreateResponse:
    row = db.execute(
        select(Order, Slot)
        .join(Slot, Order.slot_id == Slot.id)
        .where(Order.id == payload.order_id, Slot.distributor_id == actor.distributor_id)
    ).first()
    if row is None:
        raise not_found()
    order, slot = row

    job = enqueue_analysis(db, order, slot, payload.goal, trace_id)
    if job.trace_id == trace_id:  # tugas baru, bukan tugas aktif yang sudah ada
        enforce_hourly_limit(db, actor.distributor_id, job.created_at)
    return AnalysisCreateResponse(job_id=job.id, status=job.status)


@router.post(
    "/analyses",
    status_code=202,
    response_model=AnalysisCreateResponse,
    summary="Antrekan tugas analisis agen untuk sebuah pesanan",
)
def create_analysis(
    payload: AnalysisCreateRequest,
    request: Request,
    actor: SessionActor = Depends(distributor_write),
    idempotency_key: str = Depends(require_idempotency_key),
    db: Session = Depends(get_api_session),
):
    trace_id = getattr(request.state, "trace_id", None) or new_trace_id()
    return run_idempotent(
        db,
        actor_id=actor.user_id,
        operation="analyses.create",
        key=idempotency_key,
        payload=payload.model_dump(mode="json"),
        status_code=202,
        action=lambda: _enqueue(db, actor, payload, trace_id),
    )


@router.get(
    "/analyses/{job_id}",
    response_model=AnalysisStatusResponse,
    summary="Status analisis (target polling web tiap 2 detik)",
)
def get_analysis_status(
    job_id: str,
    actor: SessionActor = Depends(distributor_read),
    db: Session = Depends(get_api_session),
):
    return _status(db, _find_job(db, actor, job_id))


def _cancel(db: Session, actor: SessionActor, job_id: str) -> AnalysisStatusResponse:
    job = _find_job(db, actor, job_id, lock=True)
    if job.status != "CANCELLED":
        if job.status not in ACTIVE_STATUSES or job.proposal_id is not None:
            raise ApiError(409, "JOB_NOT_CANCELLABLE", "Analisis sudah selesai dan tidak bisa dihentikan.")
        job.status = "CANCELLED"
        job.lease_until = None
        db.flush()
    return _status(db, job)


@router.post(
    "/analyses/{job_id}/cancel",
    response_model=AnalysisStatusResponse,
    summary="Hentikan analisis sebelum usulan terbit",
)
def cancel_analysis(
    job_id: str,
    actor: SessionActor = Depends(distributor_write),
    idempotency_key: str = Depends(require_idempotency_key),
    db: Session = Depends(get_api_session),
):
    return run_idempotent(
        db,
        actor_id=actor.user_id,
        operation="analyses.cancel",
        key=idempotency_key,
        payload={"job_id": job_id},
        status_code=200,
        action=lambda: _cancel(db, actor, job_id),
    )
