import { useState } from "react";
import { Icon } from "@/components/Icon";
import { formatDate, formatDayMonth } from "@/lib/format";
import { addDays } from "@/lib/week";

const MONTHS = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];
const LABELS = {
  delivery: "Kiriman resmi",
  proposal: "Usulan agen",
  shortage: "Risiko habis",
  excess: "Gudang penuh",
};
type Kind = keyof typeof LABELS;
const KINDS = Object.keys(LABELS) as Kind[];
export type CalendarEvent = { date: string; kind: Kind };
export type Period = { month: string; day?: string };

export function monthLabel(month: string) {
  return MONTHS[Number(month.slice(5)) - 1] + " " + month.slice(0, 4);
}

export function EventDates({ events, period }: { events: CalendarEvent[]; period: Period }) {
  return (
    <span className="event-dates">
      {events.map(({ kind, date }) => (
        <span key={kind} data-kind={kind} data-match={date === period.day}>
          {LABELS[kind]} <b>{date.startsWith(period.month) ? formatDayMonth(date) : formatDate(date)}</b>
        </span>
      ))}
    </span>
  );
}

export function DistributionCalendar({ today, period, events, onChange }: {
  today: string;
  period: Period;
  events: CalendarEvent[];
  onChange: (period: Period) => void;
}) {
  const { month, day } = period;
  const year = month.slice(0, 4);
  const [editing, setEditing] = useState<string | null>(null);
  const first = month + "-01";
  const date = new Date(first + "T00:00:00Z");
  const offset = (date.getUTCDay() + 6) % 7;
  const length = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  const days = Array.from({ length }, (_, index) => addDays(first, index));
  const counts = new Map<string, Record<Kind, number>>();
  const totals: Record<Kind, number> = { delivery: 0, proposal: 0, shortage: 0, excess: 0 };
  for (const event of events) {
    if (!event.date.startsWith(month)) continue;
    if (!day || event.date === day) totals[event.kind]++;
    const tally = counts.get(event.date) ?? { delivery: 0, proposal: 0, shortage: 0, excess: 0 };
    tally[event.kind]++;
    counts.set(event.date, tally);
  }

  function move(delta: number) {
    const next = new Date(date);
    next.setUTCMonth(date.getUTCMonth() + delta);
    onChange({ month: next.toISOString().slice(0, 7) });
  }

  return (
    <section className="distribution" aria-label="Kalender distribusi">
      <div className="month-nav">
        <button type="button" aria-label="Bulan sebelumnya" disabled={month === "1000-01"} onClick={() => move(-1)}>
          <Icon name="chevron" />
        </button>
        <select
          aria-label="Bulan" value={Number(month.slice(5))}
          onChange={(e) => onChange({ month: year + "-" + e.target.value.padStart(2, "0") })}
        >
          {MONTHS.map((name, index) => <option value={index + 1} key={name}>{name}</option>)}
        </select>
        <input
          aria-label="Tahun" type="number" inputMode="numeric" min="1000" max="9999"
          value={editing ?? year}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            const value = e.target.value;
            if (!/^\d{0,4}$/.test(value)) return;
            setEditing(value);
            if (/^[1-9]\d{3}$/.test(value)) onChange({ month: value + month.slice(4) });
          }}
          onBlur={() => setEditing(null)}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        />
        <button type="button" aria-label="Bulan berikutnya" disabled={month === "9999-12"} onClick={() => move(1)}>
          <Icon name="chevron" />
        </button>
        <button type="button" className="today" aria-label="Hari ini" title="Hari ini" onClick={() => onChange({ month: today.slice(0, 7), day: today })}>
          <Icon name="calendar" size={18} /><span>Hari ini</span>
        </button>
      </div>
      <div className="month-grid" role="group" aria-label={monthLabel(month)}>
        {["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"].map((name) => <span key={name}>{name}</span>)}
        {days.map((iso, index) => {
          const tally = counts.get(iso);
          const types = KINDS.filter((kind) => tally?.[kind]);
          const summary = types.map((kind) => tally![kind] + " " + LABELS[kind].toLowerCase()).join(", ");
          return (
            <button key={iso} type="button" style={index === 0 ? { gridColumn: offset + 1 } : undefined}
              aria-label={formatDate(iso) + ", " + (summary || "tanpa agenda")}
              aria-current={iso === today ? "date" : undefined}
              aria-pressed={day === iso}
              aria-controls="agenda-pesanan"
              title={summary || "Tanpa agenda"}
              onClick={() => onChange({ month, day: day === iso ? undefined : iso })}
            >
              <b>{index + 1}</b>
              <span className="day-stats" aria-hidden="true">
                {types.map((kind) => <span key={kind} data-kind={kind}>{tally![kind]}</span>)}
              </span>
            </button>
          );
        })}
      </div>
      <div className="legend" role="group" aria-label={day ? formatDate(day) : monthLabel(month)}>
        {KINDS.map((kind) => (
          <span key={kind} data-kind={kind}>{LABELS[kind]}<b>{totals[kind] || null}</b></span>
        ))}
      </div>
      <small>Usulan belum mengubah jadwal resmi. Perkiraan stok tersedia untuk 7 hari ke depan.</small>
    </section>
  );
}
