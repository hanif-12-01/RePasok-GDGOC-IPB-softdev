"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ErrorNotice } from "@/components/Notice";
import { StatusBadge } from "@/components/StatusBadge";
import { StoreMark } from "@/components/StoreMark";
import { apiGet, apiMutate, wakeAgent } from "@/lib/api-client";
import { headline, stockoutText, taskBadge, WORKING } from "@/lib/batch";
import { APP_CONFIG } from "@/lib/config";
import { formatDate, formatDayMonth, formatStore } from "@/lib/format";
import { useAction, usePolling, useResource } from "@/lib/hooks";
import { notAllowedText, reasonText, RISK_TEXT } from "@/lib/labels";
import type {
  BatchOrderFlag,
  BatchStatusPayload,
  BatchTask,
  DistributorImpact,
  ItemList,
  ProposalListItem,
} from "@/lib/types";

const ASK_WORST = "Toko mana yang paling terancam?";
const SECURE_ALL = "Amankan semua toko yang terancam kehabisan";
const ASK_FULL = "Gudang toko mana yang akan kepenuhan?";
const MAX_LENGTH = 128; // sama dengan batas server

/** Agen masih bekerja, atau menunggu stok dari toko yang bisa melahirkan tugas pengganti. */
const isLive = (turn: BatchStatusPayload) =>
  turn.active || turn.tasks.some((task) => task.status === "WAITING_INPUT");

/** Memantau satu pesan sampai agen selesai; tidak menggambar apa pun. */
function Watch({ batchId, onChange }: { batchId: string; onChange: (turn: BatchStatusPayload) => void }) {
  const batch = useResource<BatchStatusPayload>(`/batches/${encodeURIComponent(batchId)}`);
  usePolling(true, batch, APP_CONFIG.analysisPollIntervalMs);
  const { data } = batch;
  useEffect(() => {
    if (!data) return;
    onChange(data);
    // Di server tanpa pekerja, tugas yang masih menunggu dijalankan dari sini.
    if (data.active) wakeAgent({ onlyIfIdle: true });
  }, [data, onChange]);
  return null;
}

/** Alat yang sudah dijalankan agen untuk pesan ini, bukan sekadar jawaban jadi. */
function Steps({ turn }: { turn: BatchStatusPayload }) {
  const ran = (tool: string) => turn.tools.some((entry) => entry.tool === tool && entry.result_code === "OK");
  const checks = turn.tools.filter(
    ({ tool, result_code }) => (tool === "check_swap" || tool === "check_delay") && result_code === "OK"
  ).length;
  const steps = [
    ran("plan_task") && "Memahami pesan",
    ran("scan_orders") && `Memeriksa ${turn.orders.length} kiriman`,
    ran("queue_subtasks") && turn.tasks.length > 0 && `Membagi ${turn.tasks.length} tugas`,
    checks > 0 && `Menghitung ${checks} kemungkinan`,
    ran("answer_user") && "Menjawab",
  ].filter((step): step is string => Boolean(step));
  if (steps.length === 0) return null;
  return (
    <div className="chat-steps">
      <ul aria-label="Langkah agen">
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ul>
      <Link href={`/rencana/${encodeURIComponent(turn.batch_id)}`}>
        Rincian<span className="sr-only"> langkah agen untuk “{turn.instruction}”</span>
      </Link>
    </div>
  );
}

function Draft({
  task,
  impact,
  onDiscard,
  busy,
}: {
  task: BatchTask;
  impact?: DistributorImpact;
  onDiscard: () => void;
  busy: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const badge = taskBadge(task);
  const isDraft = task.proposal_state === "DRAFT";
  return (
    <li className="chat-draft">
      <div className="chat-draft-head">
        <span className="todo-pair">
          <StoreMark storeId={task.store_id} />
          {task.partner_store_id && <StoreMark storeId={task.partner_store_id} />}
        </span>
        <strong>
          {formatStore(task.store_id)} tukar dengan{" "}
          {task.partner_store_id ? formatStore(task.partner_store_id) : "toko lain"}
        </strong>
        <StatusBadge label={badge.label} tone={badge.tone} />
      </div>
      {impact && task.proposal_state !== "DISCARDED" && task.proposal_state !== "STALE" && (
        <dl>
          {impact.orders.map((row) => (
            <div key={row.order_id}>
              <dt>{formatStore(row.store_id)}</dt>
              <dd>
                <s>{formatDate(row.current_eta_date)}</s> menjadi <b>{formatDate(row.proposed_eta_date)}</b>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {asking && isDraft ? (
        <div className="actions" role="group" aria-label="Konfirmasi buang draf">
          <span>Buang draf ini? Jadwal tidak berubah.</span>
          <button type="button" className="primary" autoFocus onClick={onDiscard} disabled={busy}>
            {busy ? "Membuang…" : "Ya, buang"}
          </button>
          <button type="button" onClick={() => setAsking(false)} disabled={busy}>
            Kembali
          </button>
        </div>
      ) : (
        task.proposal_state !== "DISCARDED" && (
          <div className="actions">
            <Link
              className={isDraft ? "button primary" : "button"}
              href={`/usulan/${encodeURIComponent(task.proposal_id ?? "")}`}
            >
              {isDraft ? "Tinjau" : "Buka usulan"}
              <span className="sr-only"> pesanan {task.order_id}</span>
            </Link>
            {isDraft && (
              <button type="button" onClick={() => setAsking(true)}>
                Buang<span className="sr-only"> draf pesanan {task.order_id}</span>
              </button>
            )}
          </div>
        )
      )}
    </li>
  );
}

function taskNote(task: BatchTask): string {
  if (task.pending_store_ids.length > 0) {
    return `Menunggu stok terbaru dari ${task.pending_store_ids.map(formatStore).join(", ")}.`;
  }
  if (WORKING.includes(task.status)) return `${taskBadge(task).label}.`;
  return task.reason_code ? reasonText(task.reason_code) : `${taskBadge(task).label}.`;
}

/** Kalimat penutup di gelembung agen; keadaan tiap tugas digambar di bawahnya. */
function sentence(turn: BatchStatusPayload): string {
  if (turn.status !== "COMPLETED" && !turn.reply && turn.reason_code && !turn.active) {
    return turn.status === "CANCELLED" ? headline(turn) : reasonText(turn.reason_code);
  }
  if (turn.status === "COMPLETED" && !turn.active && !turn.reply) {
    const drafts = turn.tasks.filter((task) => task.proposal_state === "DRAFT").length;
    if (drafts > 0) return `Saya menyiapkan ${drafts} draf. Jadwal belum berubah sampai Anda dan kedua toko setuju.`;
    if (turn.tasks.some((task) => task.proposal_id)) return "Ini keadaan terbaru dari permintaan ini.";
    return isLive(turn) ? headline(turn) : "Saya belum menemukan jadwal yang lebih aman.";
  }
  return headline(turn);
}

function Turn({
  turn,
  impactOf,
  onDiscard,
  onStop,
  busy,
}: {
  turn: BatchStatusPayload;
  impactOf: (proposalId: string) => DistributorImpact | undefined;
  onDiscard: (turn: BatchStatusPayload, task: BatchTask) => void;
  onStop: (turn: BatchStatusPayload) => void;
  busy: string | null;
}) {
  const drafts = turn.tasks.filter((task) => task.proposal_id);
  const others = turn.tasks.filter((task) => !task.proposal_id);
  // Untuk obrolan, jawaban agen sudah menjelaskan bahwa permintaannya di luar tugasnya.
  const notices = turn.plan?.not_allowed.filter((code) => !(turn.reply && code === "UNSUPPORTED")) ?? [];
  return (
    <>
      <p className="bubble mine">{turn.instruction}</p>
      <div className="bubble" data-working={turn.active}>
        {turn.note && <p>{turn.note}</p>}
        <p>
          {sentence(turn)}
          {turn.active && <i className="chat-dots" aria-hidden="true" />}
        </p>
        {notices.map((code) => (
          <p key={code} className="muted">
            {notAllowedText(code)}
          </p>
        ))}
        {drafts.length > 0 && (
          <ul className="chat-drafts">
            {drafts.map((task) => (
              <Draft
                key={task.job_id}
                task={task}
                impact={impactOf(task.proposal_id ?? "")}
                onDiscard={() => onDiscard(turn, task)}
                busy={busy === task.proposal_id}
              />
            ))}
          </ul>
        )}
        {others.length > 0 && (
          <ul className="chat-notes">
            {others.map((task) => (
              <li key={task.job_id}>
                <strong>{formatStore(task.store_id)}</strong> {taskNote(task)}
              </li>
            ))}
          </ul>
        )}
        <Steps turn={turn} />
        {isLive(turn) && (
          <button type="button" className="chip" onClick={() => onStop(turn)} disabled={busy !== null}>
            Hentikan
          </button>
        )}
      </div>
    </>
  );
}

/** Percakapan admin gudang dengan agen: bertanya, menyuruh, lalu memutuskan drafnya. */
export function AgentChat({
  risks,
  proposals,
  onSettled,
}: {
  risks: BatchOrderFlag[] | null;
  proposals: ProposalListItem[];
  /** Agen selesai atau draf dibuang: data lain di layar perlu dimuat ulang. */
  onSettled: () => void;
}) {
  const conversation = useResource<ItemList<BatchStatusPayload>>("/conversation");
  const action = useAction(conversation.reload);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState<string | null>(null);
  const [latest, setLatest] = useState<Record<string, BatchStatusPayload>>({});
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const loaded = conversation.data?.items ?? [];
  const known = new Set(loaded.map((turn) => turn.batch_id));
  const turns = [
    ...loaded.map((turn) => latest[turn.batch_id] ?? turn),
    ...Object.values(latest).filter((turn) => !known.has(turn.batch_id)),
  ];
  const working = turns.some((turn) => turn.active);
  const threatened = risks?.filter((flag) => flag.risk === "AT_RISK" || flag.risk === "AT_RISK_IF_LATE") ?? [];
  const overfull = risks?.filter((flag) => flag.overfull_from) ?? [];
  const first = threatened.find((flag) => flag.blocker === null);

  const update = useCallback((turn: BatchStatusPayload) => {
    setLatest((all) => ({ ...all, [turn.batch_id]: turn }));
  }, []);

  const wasWorking = useRef(false);
  useEffect(() => {
    if (wasWorking.current && !working) onSettled();
    wasWorking.current = working;
  }, [working, onSettled]);

  // Pesan terakhir Anda di atas kotak, supaya jawabannya terbaca dari awal. Halamannya sendiri tidak digulung.
  const last = turns.at(-1);
  const newest = `${turns.length}:${sending ?? ""}:${last?.status}:${last?.tools.length}:${last?.tasks.map((t) => t.status).join()}`;
  useEffect(() => {
    const mine = log.current?.querySelectorAll<HTMLElement>(".mine");
    const latest = mine?.[mine.length - 1];
    if (latest) log.current?.scrollTo({ top: latest.offsetTop - 14 });
  }, [newest]);

  function fill(text: string) {
    setMessage(text);
    input.current?.focus();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const instruction = message.trim();
    if (!instruction || working || action.busy) return;
    setSending(instruction);
    setMessage("");
    void action
      .run("send", async () => {
        const { batch_id } = await apiMutate<{ batch_id: string }>("POST", "/batches", { instruction });
        update(await apiGet<BatchStatusPayload>(`/batches/${encodeURIComponent(batch_id)}`));
      })
      .then((sent) => {
        setSending(null);
        if (!sent) setMessage(instruction);
      });
  }

  function discard(turn: BatchStatusPayload, task: BatchTask) {
    if (!task.proposal_id) return;
    void action.run(task.proposal_id, async () => {
      await apiMutate("POST", `/proposals/${encodeURIComponent(task.proposal_id ?? "")}/discard`, {
        revision: task.proposal_revision,
      });
      update(await apiGet<BatchStatusPayload>(`/batches/${encodeURIComponent(turn.batch_id)}`));
      onSettled();
    });
  }

  function stop(turn: BatchStatusPayload) {
    void action.run("stop", async () => {
      update(await apiMutate<BatchStatusPayload>("POST", `/batches/${encodeURIComponent(turn.batch_id)}/cancel`));
    });
  }

  const impactOf = (proposalId: string) => {
    const impact = proposals.find((item) => item.proposal_id === proposalId)?.my_impact;
    return impact && "orders" in impact ? impact : undefined;
  };
  const safe = risks?.find((flag) => flag.risk === "SAFE" && flag.blocker === null);
  const examples = [
    ASK_WORST,
    SECURE_ALL,
    ...(first ? [`Amankan ${formatStore(first.store_id)} saja`] : []),
    ...(first && safe
      ? [`Kalau ${formatStore(first.store_id)} ditukar dengan ${formatStore(safe.store_id)}, aman tidak?`]
      : []),
  ];

  return (
    <section className="command" aria-labelledby="judul-agen">
      <div className="chat">
        <div className="chat-head">
          <h2 id="judul-agen">Tanya atau suruh agen</h2>
          {turns.some((turn) => turn.model_mode === "MOCK") && (
            <StatusBadge label="Model tiruan (MOCK)" tone="wait" />
          )}
        </div>
        <div className="chat-log" ref={log} role="log" aria-label="Percakapan dengan agen" tabIndex={0}>
          <p className="bubble">
            Halo! Saya memeriksa stok semua toko dan mencarikan jadwal kiriman yang aman. Tanyakan keadaan toko,
            minta saran, atau suruh saya mengamankannya.
          </p>
          {turns.map((turn) => (
            <Turn
              key={turn.batch_id}
              turn={turn}
              impactOf={impactOf}
              onDiscard={discard}
              onStop={stop}
              busy={action.busy}
            />
          ))}
          {sending && (
            <>
              <p className="bubble mine">{sending}</p>
              <p className="bubble" data-working="true">
                Membaca pesan Anda
                <i className="chat-dots" aria-hidden="true" />
              </p>
            </>
          )}
        </div>
        {turns.filter(isLive).map((turn) => (
          <Watch key={turn.batch_id} batchId={turn.batch_id} onChange={update} />
        ))}
        <ErrorNotice error={conversation.error} onRetry={() => void conversation.reload()} />
        <ErrorNotice error={action.error} mutation />
        <form onSubmit={submit}>
          <label className="sr-only" htmlFor="pesan-agen">
            Pesan untuk agen
          </label>
          <div className="command-box">
            <input
              id="pesan-agen"
              ref={input}
              maxLength={MAX_LENGTH}
              autoComplete="off"
              placeholder="Kenapa Toko A terancam?"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
            <button type="submit" disabled={!message.trim() || working || action.busy !== null}>
              Kirim
            </button>
          </div>
          <div className="command-examples">
            {examples.map((text) => (
              <button key={text} type="button" className="chip" onClick={() => fill(text)}>
                <span className="sr-only">Contoh: </span>
                {text}
              </button>
            ))}
          </div>
        </form>
        <p className="command-note">
          Agen hanya membuat draf, paling banyak tiga sekali suruh. Anda dan kedua toko yang memutuskan.
        </p>
      </div>

      <div className="threat">
        {risks === null ? (
          <p role="status">Memeriksa stok semua toko…</p>
        ) : threatened.length === 0 ? (
          <p role="status">
            <strong>Semua toko aman</strong> Tidak ada yang terancam kehabisan dalam tujuh hari.
          </p>
        ) : (
          <>
            <p role="status">
              <b>{threatened.length}</b> toko terancam dalam tujuh hari
            </p>
            <ul>
              {threatened.map((flag) => (
                <li key={flag.order_id}>
                  <button type="button" onClick={() => fill(`Kenapa ${formatStore(flag.store_id)} terancam?`)}>
                    <StoreMark storeId={flag.store_id} tone={RISK_TEXT[flag.risk].tone} />
                    <span>
                      <strong>{formatStore(flag.store_id)}</strong>
                      <small>{stockoutText(flag) ?? RISK_TEXT[flag.risk].label}</small>
                      <span className="threat-ask">Tanya sebabnya</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {overfull.length > 0 && (
          <div className="threat-full">
            <p>
              <strong>{overfull.length} gudang kepenuhan</strong> Isinya akan melebihi daya tampung saat kiriman tiba.
            </p>
            <ul aria-label="Gudang yang akan kepenuhan">
              {overfull.map((flag) => (
                <li key={flag.order_id}>
                  {formatStore(flag.store_id)} <small>{formatDayMonth(flag.overfull_from ?? "")}</small>
                </li>
              ))}
            </ul>
            <button type="button" className="threat-ask" onClick={() => fill(ASK_FULL)}>
              Tanya agen
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
