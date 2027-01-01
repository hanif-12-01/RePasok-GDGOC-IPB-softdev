"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Empty, Skeleton } from "@/components/Empty";
import { Icon } from "@/components/Icon";
import { ErrorNotice } from "@/components/Notice";
import { apiMutate } from "@/lib/api-client";
import { useAction, useResource } from "@/lib/hooks";
import type { ItemList } from "@/lib/types";

type Thread = { thread_id: string; title: string; updated_at: string; count: number };

const clock = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short" });

/** Hari kalender menurut perangkat, bukan selisih 24 jam. */
function daysAgo(iso: string): number {
  const at = new Date(iso);
  const now = new Date();
  const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  return Math.round((midnight(now) - midnight(at)) / 86_400_000);
}

const GROUPS: { label: string; has: (age: number) => boolean }[] = [
  { label: "Hari ini", has: (age) => age <= 0 },
  { label: "Kemarin", has: (age) => age === 1 },
  { label: "7 hari terakhir", has: (age) => age > 1 && age <= 7 },
  { label: "Lebih lama", has: (age) => age > 7 },
];

function Row({
  item,
  active,
  onOpen,
  onRename,
  onDelete,
  busy,
}: {
  item: Thread;
  active: boolean;
  onOpen: () => void;
  onRename: (title: string) => Promise<boolean>;
  onDelete: () => void;
  busy: boolean;
}) {
  const [mode, setMode] = useState<"view" | "rename" | "delete">("view");
  const [title, setTitle] = useState(item.title);
  const at = new Date(item.updated_at);

  if (mode === "rename") {
    const save = (event: FormEvent) => {
      event.preventDefault();
      if (title.trim()) void onRename(title.trim()).then((ok) => ok && setMode("view"));
    };
    return (
      <li data-mode={mode}>
        <form onSubmit={save} onKeyDown={(event) => event.key === "Escape" && setMode("view")}>
          <input
            autoFocus
            aria-label={`Judul baru untuk ${item.title}`}
            maxLength={80}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <button type="submit" disabled={busy || !title.trim()} aria-label="Simpan judul">
            <Icon name="check" size={18} />
          </button>
          <button type="button" aria-label="Batal ganti judul" onClick={() => setMode("view")}>
            <Icon name="close" size={18} />
          </button>
        </form>
      </li>
    );
  }
  if (mode === "delete") {
    return (
      <li data-mode={mode} role="group" aria-label={`Hapus percakapan ${item.title}`}>
        <p>Hapus “{item.title}”? Usulan dan keputusannya tetap ada di Riwayat.</p>
        <button type="button" className="danger" autoFocus disabled={busy} onClick={onDelete}>
          {busy ? "Menghapus…" : "Ya, hapus"}
        </button>
        <button type="button" disabled={busy} onClick={() => setMode("view")}>
          Batal
        </button>
      </li>
    );
  }
  return (
    <li>
      <button type="button" className="thread" aria-current={active ? "true" : undefined} onClick={onOpen}>
        <span>{item.title}</span>
        <small>
          {daysAgo(item.updated_at) <= 1 ? clock.format(at) : day.format(at)} · {item.count} pesan Anda
        </small>
      </button>
      <span className="thread-tools">
        <button
          type="button"
          aria-label={`Ganti judul ${item.title}`}
          onClick={() => {
            setTitle(item.title);
            setMode("rename");
          }}
        >
          <Icon name="pencil" size={16} />
        </button>
        <button type="button" aria-label={`Hapus ${item.title}`} onClick={() => setMode("delete")}>
          <Icon name="trash" size={16} />
        </button>
      </span>
    </li>
  );
}

/** Riwayat percakapan dari server, dikelompokkan menurut waktu. `stamp` berubah saat ada pesan baru. */
export function ChatHistory({
  current,
  stamp,
  onOpen,
  onGone,
}: {
  current: string;
  stamp: number;
  onOpen: (thread: string) => void;
  /** Percakapan yang sedang dibuka baru saja dihapus. */
  onGone: () => void;
}) {
  const history = useResource<ItemList<Thread>>("/conversations");
  const action = useAction(history.reload);
  const [query, setQuery] = useState("");
  const { reload } = history;
  useEffect(() => {
    if (stamp > 0) void reload();
  }, [stamp, reload]);

  const items = history.data?.items ?? [];
  const wanted = query.trim().toLowerCase();
  const found = items.filter((item) => item.title.toLowerCase().includes(wanted));
  const path = (id: string) => `/conversations/${encodeURIComponent(id)}`;

  return (
    <div className="archive" role="region" aria-label="Riwayat percakapan">
      {items.length > 0 && (
        <label className="archive-search">
          <Icon name="search" size={17} />
          <span className="sr-only">Cari percakapan</span>
          <input type="search" placeholder="Cari percakapan" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      )}
      <ErrorNotice error={history.error} onRetry={() => void reload()} />
      <ErrorNotice error={action.error} mutation />
      {!history.data && history.loading && <Skeleton label="Memuat percakapan…" />}
      {history.data && items.length === 0 && (
        <Empty icon="chat" title="Belum ada percakapan">
          Pesan pertama Anda tersimpan di sini dan bisa dilanjutkan kapan saja.
        </Empty>
      )}
      {items.length > 0 && found.length === 0 && (
        <p className="muted" role="status">
          Tidak ada judul yang memuat “{query.trim()}”.
        </p>
      )}
      {GROUPS.map(({ label, has }) => {
        const group = found.filter((item) => has(daysAgo(item.updated_at)));
        return group.length === 0 ? null : (
          <section key={label} aria-label={label}>
            <h3>{label}</h3>
            <ul>
              {group.map((item) => (
                <Row
                  key={item.thread_id}
                  item={item}
                  active={item.thread_id === current}
                  busy={action.busy === item.thread_id}
                  onOpen={() => onOpen(item.thread_id)}
                  onRename={(title) =>
                    action.run(item.thread_id, async () => {
                      await apiMutate("POST", `${path(item.thread_id)}/rename`, { title });
                      await reload();
                    })
                  }
                  onDelete={() =>
                    void action
                      .run(item.thread_id, async () => {
                        await apiMutate("POST", `${path(item.thread_id)}/delete`);
                        await reload();
                      })
                      .then((ok) => {
                        if (ok && item.thread_id === current) onGone();
                      })
                  }
                />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
