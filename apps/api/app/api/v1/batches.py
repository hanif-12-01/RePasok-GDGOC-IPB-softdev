"""Satu perintah untuk banyak pesanan: `POST /batches`, `GET /batches[/{id}]`, `POST .../cancel`.

`GET /orders/risks` memberi tanda toko yang terancam sebelum ada perintah.

API hanya mengantrekan, membaca, dan menghentikan. Agen koordinator di pekerja yang memecah
perintah menjadi tugas; tiap tugas menghasilkan draf yang tetap diterbitkan, disetujui, dan
diterapkan manusia satu per satu.
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.agent import constants as c
from app.agent.coordinator import scan
from app.agent.sql_store import SqlAgentStore
from app.agent.tools import BATCH_TOOL_NAMES
from app.api.deps import distributor_read, distributor_write, require_idempotency_key
from app.api.errors import ApiError, new_trace_id, not_found
from app.api.v1.analyses import enforce_hourly_limit
from app.config import get_settings
from app.db import get_api_session
from app.models.entities import (
    AgentBatch,
    AgentJob,
    ChatThread,
    InputRequest,
    Order,
    Proposal,
    SimulationRun,
)
from app.schemas.contracts import (
    AnalysisPlan,
    BatchCreateRequest,
    BatchCreateResponse,
    BatchListItem,
    BatchListResponse,
    BatchOrderFlag,
    BatchStatusResponse,
    BatchTask,
    ChatHistory,
    ChatRenameRequest,
    ChatSummary,
    ConversationResponse,
    OrderRiskResponse,
    ToolEvent,
)
from app.services.analysis_jobs import ACTIVE_STATUSES
from app.services.auth import SessionActor
from app.services.common import new_id, utc_now
from app.services.idempotency_store import run_idempotent
from app.services.views import as_utc

router = APIRouter()

# Status yang berarti agen masih akan bekerja tanpa menunggu manusia.
WORKING_STATUSES = ("QUEUED", "RUNNING")
RECENT_BATCHES = 5
RECENT_CHATS = 200


def _find_batch(
    db: Session, actor: SessionActor, batch_id: str, *, lock: bool = False
) -> AgentBatch:
    query = select(AgentBatch).where(
        AgentBatch.id == batch_id, AgentBatch.distributor_id == actor.distributor_id,
        (AgentBatch.chat_user_id == actor.user_id) | AgentBatch.chat_user_id.is_(None),
    )
    if lock:
        query = query.with_for_update()
    batch = db.scalars(query).first()
    if batch is None:
        raise not_found()
    return batch


def _latest_tasks(db: Session, batch_id: str, *, lock: bool = False) -> list[AgentJob]:
    """Tugas terbaru tiap urutan; tugas pengganti menggantikan yang lama."""
    query = (
        select(AgentJob)
        .where(AgentJob.batch_id == batch_id)
        .order_by(AgentJob.batch_seq, AgentJob.created_at, AgentJob.id)
    )
    if lock:
        query = query.with_for_update()
    return list({job.batch_seq: job for job in db.scalars(query)}.values())


def _task(db: Session, job: AgentJob) -> BatchTask:
    proposal_state = proposal_revision = partner_order_id = partner_store_id = None
    if job.proposal_id:
        proposal_state, proposal_revision, pair = db.execute(
            select(Proposal.state, Proposal.revision, SimulationRun.pair_ids)
            .join(SimulationRun, Proposal.run_id == SimulationRun.id)
            .where(Proposal.id == job.proposal_id)
        ).one()
        partner_order_id = next(
            (order_id for order_id in pair.get("order_ids", []) if order_id != job.order_id), None
        )
        if partner_order_id:
            partner_store_id = db.scalar(
                select(Order.store_id).where(Order.id == partner_order_id)
            )
    waiting = []
    if job.status == "WAITING_INPUT":
        waiting = list(
            db.scalars(
                select(InputRequest.store_id)
                .where(InputRequest.job_id == job.id, InputRequest.answered_at.is_(None))
                .order_by(InputRequest.store_id)
            )
        )
    return BatchTask(
        seq=job.batch_seq,
        order_id=job.order_id,
        store_id=db.scalar(select(Order.store_id).where(Order.id == job.order_id)),
        job_id=job.id,
        status=job.status,
        reason_code=job.result_code,
        proposal_id=job.proposal_id,
        proposal_state=proposal_state,
        proposal_revision=proposal_revision,
        partner_order_id=partner_order_id,
        partner_store_id=partner_store_id,
        pending_store_ids=waiting,
    )


def _flag(entry: dict[str, Any]) -> BatchOrderFlag:
    """Risiko dan perkiraan tanggal habis; jumlah stok tidak pernah keluar dari toko."""
    partners = entry.get("safe_partner_ids")  # pindaian lama belum menyimpannya
    return BatchOrderFlag.model_validate(
        {**entry, "safe_partner_count": None if partners is None else len(partners)}
    )


def _status(db: Session, batch: AgentBatch) -> BatchStatusResponse:
    tasks = [_task(db, job) for job in _latest_tasks(db, batch.id)]
    plan = batch.plan or {}
    return BatchStatusResponse(
        batch_id=batch.id,
        instruction=batch.instruction,
        status=batch.status,
        reason_code=batch.result_code,
        created_at=as_utc(batch.created_at),
        active=batch.status in WORKING_STATUSES
        or any(task.status in WORKING_STATUSES for task in tasks),
        model_mode=next(
            (mode for step in reversed(batch.steps) if (mode := step.get("model_mode"))), None
        ),
        reply=plan.get("reply"),
        note=plan.get("note"),
        tools=[
            ToolEvent(
                seq=step["seq"],
                tool=step["tool"],
                result_code=step["result_code"],
                occurred_at=step["occurred_at"],
            )
            for step in batch.steps
            if step["tool"] in BATCH_TOOL_NAMES
        ],
        plan=AnalysisPlan.model_validate(plan) if batch.plan else None,
        orders=[_flag(entry) for entry in plan.get("scan", [])],
        tasks=tasks,
    )


def _is_busy(db: Session, distributor_id: str) -> bool:
    coordinating = db.scalar(
        select(func.count())
        .select_from(AgentBatch)
        .where(
            AgentBatch.distributor_id == distributor_id,
            AgentBatch.status.in_(WORKING_STATUSES),
        )
    )
    working = db.scalar(
        select(func.count())
        .select_from(AgentJob)
        .join(AgentBatch, AgentJob.batch_id == AgentBatch.id)
        .where(
            AgentBatch.distributor_id == distributor_id,
            AgentJob.status.in_(WORKING_STATUSES),
        )
    )
    return bool(coordinating or working)


def _thread_note(db: Session, actor: SessionActor, thread_id: UUID) -> ChatThread | None:
    return db.get(ChatThread, (actor.user_id, str(thread_id)))


def _edit_thread(db: Session, actor: SessionActor, thread_id: UUID) -> ChatThread:
    """Percakapan milik akun ini yang masih ada di riwayat, siap diubah."""
    owned = db.scalar(
        select(AgentBatch.id)
        .where(
            AgentBatch.distributor_id == actor.distributor_id,
            AgentBatch.chat_user_id == actor.user_id,
            AgentBatch.thread_id == str(thread_id),
        )
        .limit(1)
    )
    note = _thread_note(db, actor, thread_id)
    if owned is None or (note and note.deleted_at):
        raise not_found()
    if note is None:
        note = ChatThread(user_id=actor.user_id, thread_id=str(thread_id))
        db.add(note)
    return note


def _create(
    db: Session, actor: SessionActor, payload: BatchCreateRequest, trace_id: str
) -> BatchCreateResponse:
    # Dua perintah bersamaan dari distributor yang sama diproses bergiliran.
    db.execute(select(func.pg_advisory_xact_lock(func.hashtext(f"batch:{actor.distributor_id}"))))
    if _is_busy(db, actor.distributor_id):
        raise ApiError(
            409,
            "BATCH_ACTIVE",
            "Perintah sebelumnya masih dikerjakan. Tunggu sampai selesai atau hentikan dulu.",
        )
    if payload.thread_id and (note := _thread_note(db, actor, payload.thread_id)) and note.deleted_at:
        raise ApiError(409, "CHAT_DELETED", "Percakapan ini sudah dihapus. Mulai percakapan baru.")
    now = utc_now()
    batch = AgentBatch(
        id=new_id("batch"),
        distributor_id=actor.distributor_id,
        chat_user_id=actor.user_id,
        thread_id=str(payload.thread_id) if payload.thread_id else None,
        instruction=payload.instruction,
        status="QUEUED",
        attempts=0,
        trace_id=trace_id,
        steps=[],
        created_at=now,
    )
    db.add(batch)
    db.flush()
    enforce_hourly_limit(db, actor.distributor_id, now)
    return BatchCreateResponse(batch_id=batch.id, status=batch.status)


@router.get(
    "/orders/risks",
    response_model=OrderRiskResponse,
    summary="Risiko dan perkiraan tanggal habis tiap pesanan aktif, tanpa jumlah stok",
)
def list_order_risks(
    actor: SessionActor = Depends(distributor_read),
    db: Session = Depends(get_api_session),
):
    """Hitungan server yang sama dengan `scan_orders`; model tidak dipanggil."""
    settings = get_settings()
    store = SqlAgentStore(
        db.get_bind(),
        timezone_name=settings.default_timezone,
        policy_version=settings.policy_version,
    )
    now = utc_now()
    entries = scan(store.load_batch(actor.distributor_id, now), frozenset(), now)
    return OrderRiskResponse(
        items=[_flag(entry) for entry in entries], checked_at=now
    )


@router.post(
    "/batches",
    status_code=202,
    response_model=BatchCreateResponse,
    summary="Antrekan satu perintah untuk banyak pesanan",
)
def create_batch(
    payload: BatchCreateRequest,
    request: Request,
    actor: SessionActor = Depends(distributor_write),
    idempotency_key: str = Depends(require_idempotency_key),
    db: Session = Depends(get_api_session),
):
    trace_id = getattr(request.state, "trace_id", None) or new_trace_id()
    return run_idempotent(
        db,
        actor_id=actor.user_id,
        operation="batches.create",
        key=idempotency_key,
        payload=payload.model_dump(mode="json", exclude_none=True),
        status_code=202,
        action=lambda: _create(db, actor, payload, trace_id),
    )


@router.get("/batches", response_model=BatchListResponse, summary="Perintah terakhir")
def list_batches(
    actor: SessionActor = Depends(distributor_read),
    db: Session = Depends(get_api_session),
):
    batches = db.scalars(
        select(AgentBatch)
        .where(AgentBatch.distributor_id == actor.distributor_id,
               AgentBatch.chat_user_id == actor.user_id)
        .order_by(AgentBatch.created_at.desc(), AgentBatch.id)
        .limit(RECENT_BATCHES)
    )
    return BatchListResponse(
        items=[
            BatchListItem(
                batch_id=batch.id,
                instruction=batch.instruction,
                status=batch.status,
                created_at=as_utc(batch.created_at),
            )
            for batch in batches
        ]
    )


@router.get("/conversations", response_model=ChatHistory, summary="Riwayat percakapan akun ini")
def chat_history(
    actor: SessionActor = Depends(distributor_read),
    db: Session = Depends(get_api_session),
):
    # Judul berasal dari pesan pertama. Tidak perlu memanggil model atau memuat hasil simulasi.
    thread = AgentBatch.thread_id
    chats = (
        select(
            thread.label("thread_id"),
            func.first_value(AgentBatch.instruction).over(
                partition_by=thread, order_by=(AgentBatch.created_at, AgentBatch.id)
            ).label("first_message"),
            func.max(AgentBatch.created_at).over(partition_by=thread).label("updated_at"),
            func.count().over(partition_by=thread).label("count"),
        )
        .where(
            AgentBatch.distributor_id == actor.distributor_id,
            AgentBatch.chat_user_id == actor.user_id,
            thread.is_not(None),
        )
        .distinct()
        .subquery()
    )
    rows = db.execute(
        select(
            chats.c.thread_id,
            func.coalesce(ChatThread.title, func.left(chats.c.first_message, 80)).label("title"),
            chats.c.updated_at,
            chats.c.count,
        )
        .outerjoin(
            ChatThread,
            (ChatThread.thread_id == chats.c.thread_id) & (ChatThread.user_id == actor.user_id),
        )
        .where(ChatThread.deleted_at.is_(None))
        .order_by(chats.c.updated_at.desc(), chats.c.thread_id)
        .limit(RECENT_CHATS)
    ).mappings().all()
    return ChatHistory(items=[ChatSummary.model_validate(dict(row)) for row in rows])


@router.post(
    "/conversations/{thread_id}/rename", status_code=204, summary="Ganti judul satu percakapan"
)
def rename_chat(
    thread_id: UUID,
    payload: ChatRenameRequest,
    actor: SessionActor = Depends(distributor_write),
    db: Session = Depends(get_api_session),
) -> None:
    _edit_thread(db, actor, thread_id).title = payload.title
    db.commit()


@router.post(
    "/conversations/{thread_id}/delete",
    status_code=204,
    summary="Hapus satu percakapan dari riwayat; usulan dan keputusannya tetap ada",
)
def delete_chat(
    thread_id: UUID,
    actor: SessionActor = Depends(distributor_write),
    db: Session = Depends(get_api_session),
) -> None:
    _edit_thread(db, actor, thread_id).deleted_at = utc_now()
    db.commit()


@router.get(
    "/conversation",
    response_model=ConversationResponse,
    summary="Percakapan dengan agen yang masih diingatnya",
)
def get_conversation(
    thread_id: UUID | None = None,
    actor: SessionActor = Depends(distributor_read),
    db: Session = Depends(get_api_session),
):
    if thread_id and (note := _thread_note(db, actor, thread_id)) and note.deleted_at:
        return ConversationResponse(items=[])
    query = select(AgentBatch).where(
        AgentBatch.distributor_id == actor.distributor_id,
        AgentBatch.chat_user_id == actor.user_id,
        AgentBatch.thread_id == (str(thread_id) if thread_id else None),
    ).order_by(AgentBatch.created_at.desc(), AgentBatch.id)
    # Klien lama tanpa thread tetap membaca jendela ingatan. Arsip terpisah dari konteks model.
    if thread_id is None:
        query = query.where(
            AgentBatch.created_at >= utc_now() - timedelta(hours=c.CHAT_MEMORY_HOURS)
        ).limit(c.CHAT_MEMORY_TURNS)
    batches = db.scalars(query).all()
    return ConversationResponse(items=[_status(db, batch) for batch in reversed(batches)])


@router.get(
    "/batches/{batch_id}",
    response_model=BatchStatusResponse,
    summary="Rencana dan tugas dari satu perintah",
)
def get_batch(
    batch_id: str,
    actor: SessionActor = Depends(distributor_read),
    db: Session = Depends(get_api_session),
):
    return _status(db, _find_batch(db, actor, batch_id))


def _cancel(db: Session, actor: SessionActor, batch_id: str) -> BatchStatusResponse:
    # Perintah dikunci dulu: koordinator tidak bisa mengantrekan tugas sambil dihentikan.
    batch = _find_batch(db, actor, batch_id, lock=True)
    coordinating = batch.status in WORKING_STATUSES
    pending = [
        job
        for job in _latest_tasks(db, batch.id, lock=True)
        if job.status in ACTIVE_STATUSES and job.proposal_id is None
    ]
    if not coordinating and not pending:
        if batch.status != "CANCELLED":
            raise ApiError(409, "BATCH_NOT_CANCELLABLE", "Perintah sudah selesai dikerjakan.")
        return _status(db, batch)
    batch.status = "CANCELLED"
    batch.result_code = "CANCELLED_BY_USER"
    batch.lease_until = None
    for job in pending:
        job.status = "CANCELLED"
        job.lease_until = None
    db.flush()
    return _status(db, batch)


@router.post(
    "/batches/{batch_id}/cancel",
    response_model=BatchStatusResponse,
    summary="Hentikan sisa pekerjaan dari satu perintah",
)
def cancel_batch(
    batch_id: str,
    actor: SessionActor = Depends(distributor_write),
    idempotency_key: str = Depends(require_idempotency_key),
    db: Session = Depends(get_api_session),
):
    return run_idempotent(
        db,
        actor_id=actor.user_id,
        operation="batches.cancel",
        key=idempotency_key,
        payload={"batch_id": batch_id},
        status_code=200,
        action=lambda: _cancel(db, actor, batch_id),
    )
