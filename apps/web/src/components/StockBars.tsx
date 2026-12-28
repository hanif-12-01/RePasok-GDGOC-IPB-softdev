import type { StoreProjection } from "@/lib/types";
import { dayParts } from "@/lib/week";

/** Stok akhir tiap hari dari simulasi server. Hanya untuk toko pemilik datanya. */
export function StockBars({ title, row, unit, max }: { title: string; row: StoreProjection; unit: string; max: number }) {
  return (
    <figure className="stock-bars" data-safe={row.safe}>
      <figcaption>
        <strong>{title}</strong>
        <span>{row.total_shortage > 0 ? `Kurang ${row.total_shortage} ${unit}` : row.peak_excess > 0 ? "Rak penuh" : "Cukup"}</span>
      </figcaption>
      <ol>
        {row.days.map((day) => {
          const { weekday, day: number } = dayParts(day.date);
          return (
            <li key={day.date} data-empty={day.shortage > 0}>
              <span className="bar-track">
                <b>{day.shortage > 0 ? `-${day.shortage}` : day.stock}</b>
                <i style={{ height: `${day.shortage > 0 ? 0 : Math.round((day.stock / max) * 100)}%` }} />
              </span>
              <small>
                {weekday} {number}
              </small>
              {day.arrivals > 0 && <em>Tiba {day.arrivals}</em>}
            </li>
          );
        })}
      </ol>
    </figure>
  );
}
