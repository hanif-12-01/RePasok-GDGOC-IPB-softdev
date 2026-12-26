import { formatDateTime } from "@/lib/format";
import { reasonText, toolLabel } from "@/lib/labels";
import type { ToolLogEntry } from "@/lib/types";

/** Panggilan berurutan ke alat yang sama dengan hasil yang sama ditulis satu baris. */
function groupTools(tools: ToolLogEntry[]): { entry: ToolLogEntry; times: number }[] {
  const groups: { entry: ToolLogEntry; times: number }[] = [];
  for (const entry of [...tools].sort((a, b) => a.seq - b.seq)) {
    const last = groups.at(-1);
    if (last && last.entry.tool === entry.tool && last.entry.result_code === entry.result_code) last.times++;
    else groups.push({ entry, times: 1 });
  }
  return groups;
}

export function ToolTrail({ tools }: { tools: ToolLogEntry[] }) {
  if (tools.length === 0) return <p>Belum ada alat yang tercatat.</p>;
  return (
    <ol className="events">
      {groupTools(tools).map(({ entry, times }) => (
        <li key={entry.seq}>
          <time dateTime={entry.occurred_at}>{formatDateTime(entry.occurred_at)}</time>
          <span>
            <strong>
              {toolLabel(entry.tool)}
              {times > 1 && ` (${times} kali)`}
            </strong>{" "}
            <code>{entry.tool}</code>
          </span>
          <span>Hasil: {entry.result_code === "OK" ? "Berhasil" : reasonText(entry.result_code)}</span>
        </li>
      ))}
    </ol>
  );
}
