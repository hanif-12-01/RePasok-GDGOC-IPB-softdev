import { formatDate } from "@/lib/format";
import { dayParts } from "@/lib/week";

function Day({ date, kind }: { date: string; kind: "now" | "old" | "new" }) {
  const { weekday, day } = dayParts(date);
  return (
    <span className="day-box" data-kind={kind}>
      <small>{weekday}</small>
      <b>{day}</b>
    </span>
  );
}

/** Judul kolom tujuh hari; isinya sudah dibacakan pada tiap jalur. */
export function WeekHead({ days, today }: { days: string[]; today?: string }) {
  return (
    <span className="lane-days week-head" aria-hidden="true">
      {days.map((date) => {
        const { weekday, day } = dayParts(date);
        return (
          <span key={date} data-today={date === today}>
            {date === today ? "Hari ini" : weekday} <b>{day}</b>
          </span>
        );
      })}
    </span>
  );
}

/**
 * Satu kiriman pada tujuh hari. Tanpa `to`: kotak tanggal tiba. Dengan `to`: kotak lama,
 * panah, dan kotak tanggal yang diusulkan.
 */
export function WeekLane({ days, from, to }: { days: string[]; from: string; to?: string }) {
  const start = days.indexOf(from);
  const end = to ? days.indexOf(to) : -1;
  const moved = to !== undefined && to !== from;
  return (
    <span className="lane-days">
      <span className="sr-only">
        {moved ? `Tiba ${formatDate(from)}, diusulkan menjadi ${formatDate(to)}` : `Tiba ${formatDate(from)}`}
      </span>
      {days.map((date, index) => (
        <i key={date} style={{ gridColumn: index + 1 }} aria-hidden="true" />
      ))}
      {start < 0 && (
        <span className="lane-outside" aria-hidden="true">
          {formatDate(from)}
        </span>
      )}
      {start >= 0 && (
        <span className="lane-cell" style={{ gridColumn: start + 1 }} aria-hidden="true">
          <Day date={from} kind={moved ? "old" : "now"} />
        </span>
      )}
      {moved && start >= 0 && end >= 0 && (
        <>
          <span
            className="lane-move"
            data-back={end < start}
            style={{
              gridColumn: `${Math.min(start, end) + 1} / ${Math.max(start, end) + 2}`,
              marginInline: `${50 / (Math.abs(end - start) + 1)}%`,
            }}
            aria-hidden="true"
          />
          <span className="lane-cell" style={{ gridColumn: end + 1 }} aria-hidden="true">
            <Day date={to} kind="new" />
          </span>
        </>
      )}
    </span>
  );
}
