"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { ChatHistory } from "@/components/ChatHistory";
import { Skeleton } from "@/components/Empty";
import { Icon } from "@/components/Icon";
import { NavIcon } from "@/components/NavIcon";
import { ErrorNotice } from "@/components/Notice";
import { StatusBadge } from "@/components/StatusBadge";
import { StoreMark } from "@/components/StoreMark";
import { apiGet, apiMutate, wakeAgent } from "@/lib/api-client";
import { headline, taskBadge, WORKING } from "@/lib/batch";
import { activeThread, newThreadId, openThread, readDraft, writeDraft } from "@/lib/chat";
import { APP_CONFIG } from "@/lib/config";
import { formatDate, formatStore } from "@/lib/format";
import { useAction, usePolling, useResource } from "@/lib/hooks";
import { notAllowedText, reasonText } from "@/lib/labels";
import type {
  BatchOrderFlag,
  BatchStatusPayload,
  BatchTask,
  DistributorImpact,
  ItemList,
  ProposalListItem,
} from "@/lib/types";

const MAX_LENGTH = 500; // sama dengan batas server
const clock = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit" });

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
    <ul className="chat-steps" aria-label="Langkah agen">
      {steps.map((step) => (
        <li key={step}>
          <Icon name="check" size={14} /> {step}
        </li>
      ))}
    </ul>
  );
}

const SETTLED = ["DISCARDED", "STALE", "REJECTED", "EXPIRED"];

/** Kartu usulan: perubahan jadwalnya dan langkah berikutnya. Keputusan tetap di tangan manusia. */
function Draft({
  task,
  impact,
  onPublish,
  onDiscard,
  busy,
}: {
  task: BatchTask;
  impact?: DistributorImpact;
  onPublish: () => void;
  onDiscard: () => void;
  busy: boolean;
}) {
  const [asking, setAsking] = useState<"publish" | "discard" | null>(null);
  const badge = taskBadge(task);
  const state = task.proposal_state;
  const isDraft = state === "DRAFT";
  const id = encodeURIComponent(task.proposal_id ?? "");
  const partner = task.partner_store_id ? formatStore(task.partner_store_id) : "toko lain";
  return (
    <li className="chat-draft">
      <div className="chat-draft-head">
        <span className="todo-pair">
          <StoreMark storeId={task.store_id} />
          {task.partner_store_id && <StoreMark storeId={task.partner_store_id} />}
        </span>
        <strong>
          {formatStore(task.store_id)} tukar dengan {partner}
        </strong>
        <StatusBadge label={badge.label} tone={badge.tone} />
      </div>
      {impact && !SETTLED.includes(state ?? "") && (
        <dl>
          {impact.orders.map((row) => (
            <div key={row.order_id}>
              <dt>{formatStore(row.store_id)}</dt>
              <dd>
                <s>{formatDate(row.current_eta_date)}</s> <span className="sr-only">menjadi</span>
                <Icon name="arrow" size={16} /> <b>{formatDate(row.proposed_eta_date)}</b>
                {state === "PENDING" && (
                  <small>{row.decision === "APPROVE" ? "Sudah setuju" : "Belum menjawab"}</small>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {asking && isDraft ? (
        <div className="actions" role="group" aria-label={asking === "publish" ? "Konfirmasi kirim" : "Konfirmasi buang draf"}>
          <span>
            {asking === "publish"
              ? `${formatStore(task.store_id)} dan ${partner} akan diminta menjawab. Jadwal belum berubah.`
              : "Buang draf ini? Jadwal tidak berubah."}
          </span>
          <button type="button" className="primary" autoFocus disabled={busy} onClick={asking === "publish" ? onPublish : onDiscard}>
            {busy ? "Memproses…" : asking === "publish" ? "Ya, kirim" : "Ya, buang"}
          </button>
          <button type="button" onClick={() => setAsking(null)} disabled={busy}>
            Kembali
          </button>
        </div>
      ) : (
        state !== "DISCARDED" && (
          <div className="actions">
            <Link
              className={isDraft || state === "READY" ? "button primary" : "button"}
              href={state === "READY" ? `/pengesahan/${id}` : `/usulan/${id}`}
            >
              {isDraft ? "Tinjau" : state === "READY" ? "Periksa dan sahkan" : "Buka usulan"}
              <span className="sr-only"> pesanan {task.order_id}</span>
            </Link>
            {isDraft && (
              <>
                <button type="button" onClick={() => setAsking("publish")}>
                  Kirim ke toko<span className="sr-only"> untuk pesanan {task.order_id}</span>
                </button>
                <button type="button" className="quiet" onClick={() => setAsking("discard")}>
                  Buang<span className="sr-only"> draf pesanan {task.order_id}</span>
                </button>
              </>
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
  proposalOf,
  onDecide,
  onStop,
  busy,
}: {
  turn: BatchStatusPayload;
  proposalOf: (proposalId: string | null) => ProposalListItem | undefined;
  onDecide: (turn: BatchStatusPayload, task: BatchTask, verb: "publish" | "discard") => void;
  onStop: (turn: BatchStatusPayload) => void;
  busy: string | null;
}) {
  const drafts = turn.tasks.filter((task) => task.proposal_id);
  const others = turn.tasks.filter((task) => !task.proposal_id);
  // Untuk obrolan, jawaban agen sudah menjelaskan bahwa permintaannya di luar tugasnya.
  const notices = turn.plan?.not_allowed.filter((code) => !(turn.reply && code === "UNSUPPORTED")) ?? [];
  return (
    <>
      <p className="bubble mine">
        {turn.instruction}
        <time dateTime={turn.created_at}>{clock.format(new Date(turn.created_at))}</time>
      </p>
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
            {drafts.map((task) => {
              const proposal = proposalOf(task.proposal_id);
              const impact = proposal?.my_impact;
              return (
                <Draft
                  key={task.job_id}
                  // Daftar usulan lebih baru daripada pesan ini: toko bisa menjawab belakangan.
                  task={{
                    ...task,
                    proposal_state: proposal?.state ?? task.proposal_state,
                    proposal_revision: proposal?.revision ?? task.proposal_revision,
                  }}
                  impact={impact && "orders" in impact ? impact : undefined}
                  onPublish={() => onDecide(turn, task, "publish")}
                  onDiscard={() => onDecide(turn, task, "discard")}
                  busy={busy === task.proposal_id}
                />
              );
            })}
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
        {turn.tools.length > 0 && (
          <Link className="task-detail" href={`/rencana/${encodeURIComponent(turn.batch_id)}`}>
            {turn.tasks.length > 0 ? "Rincian tugas" : "Rincian langkah"} <Icon name="arrow" size={15} />
          </Link>
        )}
        {isLive(turn) && (
          <button type="button" className="chip" onClick={() => onStop(turn)} disabled={busy !== null}>
            Hentikan
          </button>
        )}
      </div>
    </>
  );
}

type Props = {
  userId: string;
  risks: BatchOrderFlag[] | null;
  proposals: ProposalListItem[];
  /** Jadwal atau usulan mungkin berubah; selesai setelah data baru dimuat. */
  onSettled: () => Promise<unknown>;
  /** Pesanan yang sedang dibuka di papan: contoh pertanyaan mengikuti tokonya. */
  focus?: BatchOrderFlag;
  /** Pertanyaan dari layar lain, mis. tombol Tanya agen. */
  ask?: { text: string; id: number } | null;
  /** Halaman penuh dengan riwayat di samping; tanpa ini berupa panel di sebelah jadwal. */
  page?: boolean;
};

export function AgentChat({ userId, page = false, ...props }: Props) {
  const [thread, setThread] = useState("");
  const [listing, setListing] = useState(false);
  const [stamp, setStamp] = useState(0);
  useEffect(() => setThread(activeThread(userId)), [userId]);
  const sent = useCallback(() => setStamp((count) => count + 1), []);
  useEffect(() => setListing(false), [props.ask]);

  function choose(id: string) {
    openThread(userId, id);
    setThread(id);
    setListing(false);
  }
  const startNew = () => choose(newThreadId());

  return (
    <section className="command" data-page={page} data-listing={listing} aria-labelledby="judul-agen">
      {(page || listing) && (
        <div className="chat-side">
          <button type="button" className="chat-new" onClick={startNew}>
            <Icon name="plus" size={18} /> Chat baru
          </button>
          <ChatHistory current={thread} stamp={stamp} onOpen={choose} onGone={startNew} />
        </div>
      )}
      <div className="chat-main">
        <div className="chat-head">
          <h2 id="judul-agen">
            <NavIcon href="/agen" size={36} />
            Agen RePasok
          </h2>
          <div>
            <button type="button" title="Chat baru" aria-label="Chat baru" onClick={startNew}>
              <Icon name="plus" />
            </button>
            <button
              type="button"
              title="Riwayat percakapan"
              aria-label="Riwayat percakapan"
              aria-expanded={listing}
              onClick={() => setListing(!listing)}
            >
              <Icon name={listing ? "close" : "history"} />
            </button>
            {!page && (
              <Link href="/agen" title="Buka layar penuh" aria-label="Buka percakapan layar penuh">
                <Icon name="expand" />
              </Link>
            )}
          </div>
        </div>
        {thread && <Conversation key={thread} {...props} thread={thread} onSent={sent} onLost={startNew} />}
      </div>
    </section>
  );
}

type Example = { icon: ComponentProps<typeof Icon>["name"]; text: string };

/** Contoh perintah dari keadaan stok sekarang; yang sedang dibuka di papan didahulukan. */
function examplesFor(risks: BatchOrderFlag[] | null, focus: BatchOrderFlag | undefined): Example[] {
  const threatened = risks?.filter((flag) => flag.risk === "AT_RISK" || flag.risk === "AT_RISK_IF_LATE") ?? [];
  const safe = risks?.find((flag) => flag.risk === "SAFE" && !flag.blocker);
  if (focus) {
    const store = formatStore(focus.store_id);
    const weak = threatened.includes(focus);
    return [
      { icon: "alert", text: weak ? `Kenapa ${store} terancam?` : `Apakah stok ${store} aman?` },
      ...(weak && !focus.blocker ? [{ icon: "swap", text: `Amankan ${store} saja` } as const] : []),
      ...(safe && safe !== focus
        ? [{ icon: "box", text: `Kalau ${store} ditukar dengan ${formatStore(safe.store_id)}, aman tidak?` } as const]
        : []),
    ];
  }
  const first = threatened.find((flag) => !flag.blocker);
  return [
    { icon: "alert", text: "Toko mana yang paling terancam?" },
    { icon: "swap", text: "Amankan semua toko yang terancam kehabisan" },
    ...(risks?.some((flag) => flag.overfull_from)
      ? [{ icon: "warehouse", text: "Gudang toko mana yang akan kepenuhan?" } as const]
      : []),
    ...(first && safe
      ? [
          {
            icon: "box",
            text: `Kalau ${formatStore(first.store_id)} ditukar dengan ${formatStore(safe.store_id)}, aman tidak?`,
          } as const,
        ]
      : []),
  ];
}

function situation(risks: BatchOrderFlag[] | null): string {
  if (!risks) return "Saya sedang membaca keadaan stok semua toko.";
  const stores = (flags: BatchOrderFlag[]) => new Set(flags.map((flag) => flag.store_id)).size;
  const weak = stores(risks.filter((flag) => flag.risk === "AT_RISK" || flag.risk === "AT_RISK_IF_LATE"));
  const full = stores(risks.filter((flag) => flag.overfull_from));
  if (!weak && !full) return "Tidak ada toko yang terancam dalam tujuh hari ini, dari pesanan yang bisa diperiksa.";
  const parts = [weak && `${weak} toko terancam kehabisan`, full && `${full} gudang akan kepenuhan`].filter(Boolean);
  return `Saat ini ${parts.join(" dan ")}. Mau mulai dari mana?`;
}

const PAGE_SIZE = 20;

function Conversation({
  thread,
  risks,
  proposals,
  onSettled,
  focus,
  ask,
  onSent,
  onLost,
}: Omit<Props, "userId" | "page"> & { thread: string; onSent: () => void; onLost: () => void }) {
  const conversation = useResource<ItemList<BatchStatusPayload>>(
    "/conversation?thread_id=" + encodeURIComponent(thread)
  );
  const action = useAction(conversation.reload);
  const [message, setMessage] = useState(() => readDraft(thread));
  const [sending, setSending] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ text: string; after: number } | null>(null);
  const [latest, setLatest] = useState<Record<string, BatchStatusPayload>>({});
  const [shown, setShown] = useState(PAGE_SIZE);
  const [away, setAway] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  const loaded = conversation.data?.items ?? [];
  const known = new Set(loaded.map((turn) => turn.batch_id));
  const turns = [
    ...loaded.map((turn) => latest[turn.batch_id] ?? turn),
    ...Object.values(latest).filter((turn) => !known.has(turn.batch_id)),
  ];
  const last = turns.at(-1);
  const working = turns.some((turn) => turn.active);
  const blocked = working || action.busy !== null;
  // Jawaban server hilang di jaringan, tetapi pesannya ternyata sampai.
  const lost = failed && !(turns.length > failed.after && last?.instruction === failed.text) ? failed : null;
  const examples = examplesFor(risks, focus);
  const empty = conversation.data !== null && turns.length === 0 && !sending && !lost;

  const update = useCallback((turn: BatchStatusPayload) => {
    setLatest((all) => ({ ...all, [turn.batch_id]: turn }));
  }, []);

  const wasWorking = useRef(false);
  useEffect(() => {
    if (wasWorking.current && !working) void onSettled();
    wasWorking.current = working;
  }, [working, onSettled]);

  // Tulisan yang belum terkirim bertahan saat pindah menu atau halaman dimuat ulang.
  useEffect(() => writeDraft(thread, message || (lost?.text ?? "")), [thread, message, lost]);

  // Kotak pesan tumbuh mengikuti isinya.
  useLayoutEffect(() => {
    const box = input.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight}px`;
  }, [message]);

  useEffect(() => {
    if (!ask) return;
    setMessage(ask.text);
    input.current?.focus();
  }, [ask]);

  // Pesan terakhir Anda diletakkan di atas supaya jawabannya terbaca dari awal.
  // Berhenti mengikuti begitu Anda menggulir sendiri untuk membaca pesan lama.
  const follow = useRef(true);
  const placed = useRef(0);
  const toLatest = useCallback(() => {
    const box = log.current;
    const mine = box?.querySelectorAll<HTMLElement>(".mine");
    const newest = mine?.[mine.length - 1];
    if (!box || !newest) return;
    box.scrollTo({ top: newest.offsetTop - 14 });
    placed.current = box.scrollTop;
    follow.current = true;
    setAway(false);
  }, []);
  const change = `${turns.length}:${sending ?? ""}:${lost ? 1 : 0}:${last?.status}:${last?.tools.length}:${last?.tasks
    .map((task) => task.status)
    .join()}`;
  useEffect(() => {
    if (follow.current) toLatest();
  }, [change, toLatest]);

  // Ponsel diputar atau jendela diubah ukurannya: pesan terakhir tetap di tempatnya.
  useEffect(() => {
    const box = log.current;
    if (!box) return;
    const observer = new ResizeObserver(() => follow.current && toLatest());
    observer.observe(box);
    return () => observer.disconnect();
  }, [toLatest]);

  function handleScroll() {
    const box = log.current;
    if (!box) return;
    const fromEnd = box.scrollHeight - box.clientHeight - box.scrollTop;
    follow.current = Math.abs(box.scrollTop - placed.current) < 40 || fromEnd < 40;
    setAway(!follow.current && fromEnd > 160);
  }

  function fill(text: string) {
    setMessage(text);
    input.current?.focus();
  }

  function send(text: string) {
    const instruction = text.trim();
    if (!instruction || blocked) return;
    follow.current = true;
    setFailed(null);
    setSending(instruction);
    const after = turns.length;
    void action
      .run("send", async () => {
        const { batch_id } = await apiMutate<{ batch_id: string }>("POST", "/batches", {
          instruction,
          thread_id: thread,
        });
        update(await apiGet<BatchStatusPayload>(`/batches/${encodeURIComponent(batch_id)}`));
      })
      .then((ok) => {
        setSending(null);
        if (ok) onSent();
        else setFailed({ text: instruction, after });
      });
  }

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!message.trim() || blocked) return;
    const text = message;
    setMessage("");
    send(text);
  }

  function handleKey(event: KeyboardEvent) {
    // Papan ketik ponsel: Enter membuat baris baru, kirim lewat tombolnya.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    if (window.matchMedia("(pointer: coarse)").matches) return;
    event.preventDefault();
    submit();
  }

  function decide(turn: BatchStatusPayload, task: BatchTask, verb: "publish" | "discard") {
    if (!task.proposal_id) return;
    const id = task.proposal_id;
    const revision = proposals.find((item) => item.proposal_id === id)?.revision ?? task.proposal_revision;
    void action.run(id, async () => {
      await apiMutate("POST", `/proposals/${encodeURIComponent(id)}/${verb}`, { revision });
      update(await apiGet<BatchStatusPayload>(`/batches/${encodeURIComponent(turn.batch_id)}`));
      await onSettled();
    });
  }

  function stop(turn: BatchStatusPayload) {
    void action.run("stop", async () => {
      update(await apiMutate<BatchStatusPayload>("POST", `/batches/${encodeURIComponent(turn.batch_id)}/cancel`));
    });
  }

  return (
    <div className="chat">
      <div className="chat-scroll">
        <div
          className="chat-log"
          ref={log}
          role="log"
          aria-label="Percakapan dengan agen"
          tabIndex={0}
          onScroll={handleScroll}
        >
          {!conversation.data && conversation.loading && <Skeleton label="Memuat percakapan…" rows={3} />}
          {empty && (
            <div className="welcome">
              <NavIcon href="/agen" size={64} />
              <h3>Apa yang ingin Anda atur?</h3>
              <p>{situation(risks)}</p>
              <ul>
                {examples.map(({ icon, text }) => (
                  <li key={text}>
                    <button type="button" onClick={() => fill(text)}>
                      <Icon name={icon} size={19} />
                      <span>
                        <span className="sr-only">Contoh: </span>
                        {text}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {turns.length > shown && (
            <button className="chip" type="button" onClick={() => setShown(shown + PAGE_SIZE)}>
              Tampilkan pesan sebelumnya ({turns.length - shown})
            </button>
          )}
          {turns.slice(-shown).map((turn) => (
            <Turn
              key={turn.batch_id}
              turn={turn}
              proposalOf={(id) => proposals.find((item) => item.proposal_id === id)}
              onDecide={decide}
              onStop={stop}
              busy={action.busy}
            />
          ))}
          {sending && (
            <>
              <p className="bubble mine">{sending}</p>
              <p className="bubble" data-working="true">
                Mengirim pesan Anda
                <i className="chat-dots" aria-hidden="true" />
              </p>
            </>
          )}
          {lost && !sending && (
            <div className="bubble mine" data-failed="true" role="alert">
              <p>{lost.text}</p>
              <p className="muted">Belum terkirim. {action.error?.message}</p>
              <div className="actions">
                {action.error?.payload.code === "CHAT_DELETED" ? (
                  <button type="button" onClick={onLost}>
                    Mulai chat baru
                  </button>
                ) : (
                  <button type="button" className="primary" disabled={blocked} onClick={() => send(lost.text)}>
                    Kirim ulang
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    fill(lost.text);
                    setFailed(null);
                  }}
                >
                  Ubah
                </button>
              </div>
            </div>
          )}
        </div>
        {away && (
          <button type="button" className="chat-latest" onClick={toLatest}>
            <Icon name="down" size={16} /> Ke pesan terbaru
          </button>
        )}
      </div>
      {turns.filter(isLive).map((turn) => (
        <Watch key={turn.batch_id} batchId={turn.batch_id} onChange={update} />
      ))}
      <ErrorNotice error={conversation.error} onRetry={() => void conversation.reload()} />
      {!lost && !failed && <ErrorNotice error={action.error} mutation />}
      <form onSubmit={submit}>
        {!empty && !blocked && !message && conversation.data && (
          <div className="command-examples">
            {examples.slice(0, 3).map(({ text }) => (
              <button key={text} type="button" className="chip" onClick={() => fill(text)}>
                <span className="sr-only">Contoh: </span>
                {text}
              </button>
            ))}
          </div>
        )}
        <label className="sr-only" htmlFor="pesan-agen">
          Pesan untuk agen
        </label>
        <div className="command-box">
          <textarea
            id="pesan-agen"
            ref={input}
            rows={1}
            maxLength={MAX_LENGTH}
            autoComplete="off"
            placeholder="Tulis pesan…"
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            onKeyDown={handleKey}
          />
          <button type="submit" disabled={!message.trim() || blocked}>
            <Icon name="send" size={18} />
            <span className="sr-only">Kirim</span>
          </button>
        </div>
      </form>
      <p className="command-note">
        {message.length > MAX_LENGTH - 100
          ? `${message.length} dari ${MAX_LENGTH} karakter`
          : "Agen menyiapkan draf. Anda dan kedua toko yang memutuskan."}
        {turns.some((turn) => turn.model_mode === "MOCK") && <b>Model tiruan (MOCK)</b>}
      </p>
    </div>
  );
}
