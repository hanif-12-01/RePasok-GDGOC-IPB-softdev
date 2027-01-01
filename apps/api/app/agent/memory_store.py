"""`AgentStore` di memori untuk tes. Bukan untuk produksi dan tidak aman-thread."""

from __future__ import annotations

from collections.abc import Callable, Sequence
from dataclasses import dataclass, replace
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from app.agent import constants as c
from app.agent.ports import (
    BatchData,
    BatchLease,
    BatchRecord,
    CaseData,
    EventRecord,
    InputRequest,
    JobLease,
    JobRecord,
    LeaseLost,
    OrderBundle,
    PastTask,
    PastTurn,
    SimulationRunRecord,
    StaleData,
)
from app.domain.types import DeliverySlot, OrderRecord, StockState
from app.services.idempotency import hash_request_payload


def anchor_version(
    order: OrderRecord,
    slot: DeliverySlot,
    snapshot_id: str | None,
    local_base_date: date,
    policy_version: str,
) -> str:
    """Tiruan `services.job_versioning.compute_order_input_version` tanpa database.

    Kesetaraannya dijaga oleh tes di `test_agent_executor.py`.
    """
    digest = hash_request_payload(
        {
            "order_id": order.order_id,
            "order_revision": order.revision,
            "slot_id": slot.slot_id,
            "slot_revision": slot.revision,
            "snapshot_id": snapshot_id,
            "local_base_date": local_base_date.isoformat(),
            "policy_version": policy_version,
        }
    )
    return f"o1:{digest}"


@dataclass(frozen=True)
class DraftRecord:
    proposal_id: str
    job_id: str
    run_id: str
    state: str
    created_at: datetime


class InMemoryAgentStore:
    def __init__(
        self, timezone_name: str = "Asia/Makassar", policy_version: str = "v0.1-draft"
    ) -> None:
        self.timezone_name = timezone_name
        self.policy_version = policy_version
        self.orders: dict[str, OrderRecord] = {}
        self.slots: dict[str, DeliverySlot] = {}
        self.stocks: dict[tuple[str, str], StockState] = {}
        self.held_order_ids: set[str] = set()
        self.rejected_pairs: set[frozenset[str]] = set()
        self.jobs: dict[str, JobRecord] = {}
        self.events: dict[str, list[EventRecord]] = {}
        self.runs: dict[str, SimulationRunRecord] = {}
        self.drafts: dict[str, DraftRecord] = {}
        self.input_requests: dict[str, tuple[InputRequest, ...]] = {}
        self.batches: dict[str, BatchRecord] = {}
        self._snapshot_seq = 0

    # --- penyiapan data tes ---------------------------------------------------

    def add_order(self, order: OrderRecord, slot: DeliverySlot) -> None:
        self.orders[order.order_id] = order
        self.slots[slot.slot_id] = slot

    def heartbeat(self, now_utc: datetime, model_mode: str) -> None:
        self.last_heartbeat = (now_utc, model_mode)

    def set_stock(
        self,
        store_id: str,
        sku: str,
        *,
        available: int,
        capacity: int,
        daily_demand: int,
        measured_at: datetime,
    ) -> StockState:
        previous = self.stocks.get((store_id, sku))
        self._snapshot_seq += 1
        stock = StockState(
            store_id=store_id,
            sku=sku,
            snapshot_id=f"snap-{self._snapshot_seq}",
            available=available,
            capacity=capacity,
            daily_demand=daily_demand,
            measured_at=measured_at,
            revision=(previous.revision + 1) if previous else 1,
        )
        self.stocks[(store_id, sku)] = stock
        return stock

    def _bundle(self, order: OrderRecord) -> OrderBundle:
        return OrderBundle(
            order=order,
            slot=self.slots[order.slot_id],
            stock=self.stocks.get((order.store_id, order.sku)),
            on_hold=order.order_id in self.held_order_ids,
        )

    def _anchor_version(self, bundle: OrderBundle, now_utc: datetime) -> str:
        return anchor_version(
            bundle.order,
            bundle.slot,
            bundle.stock.snapshot_id if bundle.stock else None,
            now_utc.astimezone(ZoneInfo(self.timezone_name)).date(),
            self.policy_version,
        )

    def create_job(
        self, job_id: str, order_id: str, now_utc: datetime, goal: str = "FIND_SAFE_SWAP"
    ) -> JobRecord:
        bundle = self._bundle(self.orders[order_id])
        job = JobRecord(
            job_id=job_id,
            order_id=order_id,
            goal=goal,
            input_version=self._anchor_version(bundle, now_utc),
            status=c.JOB_STATUS_QUEUED,
            attempts=0,
            lease_until=None,
            trace_id=f"trace-{job_id}",
            created_at=now_utc,
        )
        self.jobs[job_id] = job
        return job

    def cancel_job(self, job_id: str) -> None:
        self.jobs[job_id] = replace(
            self.jobs[job_id], status=c.JOB_STATUS_CANCELLED, lease_until=None
        )

    # --- AgentStore -----------------------------------------------------------

    def claim_job(
        self, now_utc: datetime, lease_seconds: int, max_recovery_attempts: int
    ) -> JobRecord | None:
        for job in sorted(self.jobs.values(), key=lambda j: (j.created_at, j.job_id)):
            expired = (
                job.status == c.JOB_STATUS_RUNNING
                and job.lease_until is not None
                and job.lease_until <= now_utc
            )
            if job.status != c.JOB_STATUS_QUEUED and not expired:
                continue
            if self._waits_for_sibling(job):
                continue
            if expired and job.attempts > max_recovery_attempts:
                self.jobs[job.job_id] = replace(
                    job,
                    status=c.JOB_STATUS_FAILED,
                    result_code="RECOVERY_EXHAUSTED",
                    lease_until=None,
                )
                continue
            claimed = replace(
                job,
                status=c.JOB_STATUS_RUNNING,
                attempts=job.attempts + 1,
                lease_until=now_utc + timedelta(seconds=lease_seconds),
            )
            self.jobs[job.job_id] = claimed
            return claimed
        return None

    def get_job(self, job_id: str) -> JobRecord | None:
        return self.jobs.get(job_id)

    def load_case(
        self, order_id: str, now_utc: datetime, batch_id: str | None = None
    ) -> CaseData | None:
        anchor = self.orders.get(order_id)
        if anchor is None:
            return None
        anchor_bundle = self._bundle(anchor)
        rejected = frozenset(
            other
            for pair in self.rejected_pairs
            if order_id in pair
            for other in pair
            if other != order_id
        )
        return CaseData(
            anchor_order_id=order_id,
            anchor_version=self._anchor_version(anchor_bundle, now_utc),
            timezone_name=self.timezone_name,
            orders=tuple(self._bundle(o) for o in self.orders.values() if o.sku == anchor.sku),
            rejected_partner_order_ids=rejected,
            **self._batch_limits(batch_id, order_id),
        )

    def _batch_limits(self, batch_id: str | None, anchor_id: str) -> dict:
        if batch_id is None:
            return {}
        plan = self.batches[batch_id].plan or {}
        siblings = {j.order_id for j in self.jobs.values() if j.batch_id == batch_id}
        return {
            "reserved_order_ids": frozenset(
                (siblings | self._open_proposal_orders()) - {anchor_id}
            ),
            "excluded_store_ids": frozenset(plan.get("excluded_store_ids", [])),
            "only_store_ids": (
                frozenset(plan.get("only_store_ids", [])) if plan.get("only_requested") else None
            ),
        }

    def _open_proposal_orders(self) -> set[str]:
        return {
            order_id
            for draft in self.drafts.values()
            if draft.state in ("DRAFT", "PENDING", "READY")
            for order_id in (self.runs[draft.run_id].order_a_id, self.runs[draft.run_id].order_b_id)
        }

    def _waits_for_sibling(self, job: JobRecord) -> bool:
        if job.batch_id is None:
            return False
        order = [j for j in self.jobs.values() if j.batch_id == job.batch_id]
        order.sort(key=lambda j: (j.created_at, j.job_id))
        earlier = order[: order.index(job)]
        return any(j.status in (c.JOB_STATUS_QUEUED, c.JOB_STATUS_RUNNING) for j in earlier)

    # --- perintah banyak pesanan ----------------------------------------------

    def create_batch(
        self, batch_id: str, instruction: str, now_utc: datetime, distributor_id: str = "dist-1"
    ) -> BatchRecord:
        batch = BatchRecord(
            batch_id=batch_id,
            distributor_id=distributor_id,
            instruction=instruction,
            status=c.JOB_STATUS_QUEUED,
            attempts=0,
            lease_until=None,
            trace_id=f"trace-{batch_id}",
            created_at=now_utc,
        )
        self.batches[batch_id] = batch
        return batch

    def claim_batch(
        self, now_utc: datetime, lease_seconds: int, max_recovery_attempts: int
    ) -> BatchRecord | None:
        for batch in sorted(self.batches.values(), key=lambda b: (b.created_at, b.batch_id)):
            expired = (
                batch.status == c.JOB_STATUS_RUNNING
                and batch.lease_until is not None
                and batch.lease_until <= now_utc
            )
            if batch.status != c.JOB_STATUS_QUEUED and not expired:
                continue
            if expired and batch.attempts > max_recovery_attempts:
                self.batches[batch.batch_id] = replace(
                    batch,
                    status=c.JOB_STATUS_FAILED,
                    result_code="RECOVERY_EXHAUSTED",
                    lease_until=None,
                )
                continue
            claimed = replace(
                batch,
                status=c.JOB_STATUS_RUNNING,
                attempts=batch.attempts + 1,
                lease_until=now_utc + timedelta(seconds=lease_seconds),
            )
            self.batches[batch.batch_id] = claimed
            return claimed
        return None

    def get_batch(self, batch_id: str) -> BatchRecord | None:
        return self.batches.get(batch_id)

    def load_batch(self, distributor_id: str, now_utc: datetime) -> BatchData:
        return BatchData(
            timezone_name=self.timezone_name,
            orders=tuple(
                self._bundle(o)
                for o in self.orders.values()
                if self.slots[o.slot_id].distributor_id == distributor_id
            ),
            open_proposal_order_ids=frozenset(self._open_proposal_orders()),
            rejected_pairs=frozenset(frozenset(pair) for pair in self.rejected_pairs),
        )

    def recent_turns(self, batch: BatchRecord, limit: int, since: datetime) -> list[PastTurn]:
        past = [
            b
            for b in self.batches.values()
            if b.distributor_id == batch.distributor_id
            and b.chat_user_id == batch.chat_user_id
            and b.thread_id == batch.thread_id
            and b.batch_id != batch.batch_id
            and since <= b.created_at <= batch.created_at
        ]
        past.sort(key=lambda b: b.created_at)
        return [
            PastTurn(
                instruction=b.instruction,
                result_code=b.result_code,
                reply=(b.plan or {}).get("reply"),
                tasks=tuple(
                    self._past_task(j)
                    for j in sorted(self.jobs.values(), key=lambda j: (j.created_at, j.job_id))
                    if j.batch_id == b.batch_id
                ),
            )
            for b in past[-limit:]
        ]

    def _past_task(self, job: JobRecord) -> PastTask:
        draft = self.drafts.get(job.proposal_id) if job.proposal_id else None
        partner = None
        if draft:
            run = self.runs[draft.run_id]
            partner = next(o for o in (run.order_a_id, run.order_b_id) if o != job.order_id)
        return PastTask(
            job.order_id, job.status, job.result_code, draft.state if draft else None, partner
        )

    def _fence_batch(self, lease: BatchLease, *, running: bool) -> BatchRecord:
        batch = self.batches.get(lease.batch_id)
        if batch is None or batch.attempts != lease.attempt:
            raise LeaseLost(lease.batch_id)
        if running and batch.status != c.JOB_STATUS_RUNNING:
            raise LeaseLost(lease.batch_id)
        return batch

    def record_batch_step(self, lease: BatchLease, step: dict) -> None:
        batch = self._fence_batch(lease, running=False)
        self.batches[lease.batch_id] = replace(batch, steps=(*batch.steps, step))

    def save_batch_plan(self, lease: BatchLease, plan: dict) -> None:
        batch = self._fence_batch(lease, running=True)
        self.batches[lease.batch_id] = replace(batch, plan=dict(plan))

    def queue_subtasks(
        self, lease: BatchLease, order_ids: Sequence[str], plan: dict, now_utc: datetime
    ) -> None:
        batch = self._fence_batch(lease, running=True)
        for seq, order_id in enumerate(order_ids, 1):
            job_id = f"{lease.batch_id}-{seq}"
            job = self.create_job(job_id, order_id, now_utc, goal=lease.batch_id)
            self.jobs[job_id] = replace(
                job, batch_id=lease.batch_id, created_at=now_utc + timedelta(microseconds=seq)
            )
        self.batches[lease.batch_id] = replace(
            batch,
            plan=dict(plan),
            status=c.JOB_STATUS_COMPLETED,
            result_code="SUBTASKS_QUEUED",
            lease_until=None,
        )

    def finish_batch(
        self, lease: BatchLease, status: str, result_code: str, plan: dict | None = None
    ) -> None:
        batch = self._fence_batch(lease, running=True)
        self.batches[lease.batch_id] = replace(
            batch,
            status=status,
            result_code=result_code,
            lease_until=None,
            plan=dict(plan) if plan is not None else batch.plan,
        )

    def list_events(self, job_id: str) -> Sequence[EventRecord]:
        return tuple(self.events.get(job_id, ()))

    def _fence(self, lease: JobLease, *, running: bool) -> JobRecord:
        job = self.jobs.get(lease.job_id)
        if job is None or job.attempts != lease.attempt:
            raise LeaseLost(lease.job_id)
        if running and job.status != c.JOB_STATUS_RUNNING:
            raise LeaseLost(lease.job_id)
        return job

    def record_event(self, lease: JobLease, event: EventRecord) -> None:
        self._fence(lease, running=False)
        events = self.events.setdefault(lease.job_id, [])
        if any(existing.seq == event.seq for existing in events):
            raise ValueError(f"seq ganda pada tugas {lease.job_id}: {event.seq}")
        events.append(event)

    def save_simulation_run(self, lease: JobLease, run: SimulationRunRecord) -> None:
        self._fence(lease, running=True)
        if run.run_id in self.runs:
            raise ValueError("Hasil simulasi tidak boleh ditimpa.")
        self.runs[run.run_id] = run

    def create_draft_once(
        self,
        lease: JobLease,
        run_id: str,
        now_utc: datetime,
        verify: Callable[[CaseData], bool],
    ) -> str:
        job = self.jobs.get(lease.job_id)
        if job is not None and job.attempts == lease.attempt and job.proposal_id:
            return job.proposal_id
        job = self._fence(lease, running=True)
        run = self.runs[run_id]
        if run.job_id != lease.job_id:
            raise ValueError("run_id bukan milik tugas ini.")
        case = self.load_case(job.order_id, now_utc, job.batch_id)
        if case is None or not verify(case):
            raise StaleData(run_id)
        existing = next(
            (
                d
                for d in self.drafts.values()
                if d.state == "DRAFT" and self.runs[d.run_id].input_version == run.input_version
            ),
            None,
        )
        if existing is None:
            existing = DraftRecord(
                proposal_id=f"prop-{len(self.drafts) + 1}",
                job_id=lease.job_id,
                run_id=run_id,
                state="DRAFT",
                created_at=now_utc,
            )
            self.drafts[existing.proposal_id] = existing
        self.jobs[job.job_id] = replace(
            job,
            status=c.JOB_STATUS_COMPLETED,
            proposal_id=existing.proposal_id,
            result_code="DRAFT_CREATED",
            lease_until=None,
        )
        return existing.proposal_id

    def request_input(self, lease: JobLease, requests: Sequence[InputRequest]) -> None:
        job = self._fence(lease, running=True)
        self.input_requests[job.job_id] = tuple(requests)
        self.jobs[job.job_id] = replace(
            job,
            status=c.JOB_STATUS_WAITING_INPUT,
            result_code="INPUT_REQUESTED",
            lease_until=None,
        )

    def close_case(self, lease: JobLease, reason_code: str) -> None:
        self.finish_job(lease, c.JOB_STATUS_CLOSED, reason_code)

    def finish_job(self, lease: JobLease, status: str, result_code: str) -> None:
        job = self._fence(lease, running=True)
        self.jobs[job.job_id] = replace(
            job, status=status, result_code=result_code, lease_until=None
        )
