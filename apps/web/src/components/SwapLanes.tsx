import type { ReactNode } from "react";
import { ScheduleChange } from "@/components/ScheduleChange";
import { StoreMark } from "@/components/StoreMark";
import { WeekLane } from "@/components/WeekLane";
import { formatStore } from "@/lib/format";
import type { DistributorImpact } from "@/lib/types";
import { weekFor } from "@/lib/week";

type Row = DistributorImpact["orders"][number];

/** Dua toko yang bertukar giliran, digambar pada minggu yang sama. */
export function SwapLanes({ rows, note }: { rows: Row[]; note?: (row: Row) => ReactNode }) {
  const days = weekFor(rows.flatMap((row) => [row.current_eta_date, row.proposed_eta_date]));
  return (
    <ul className="swap">
      {rows.map((row) => (
        <li key={row.order_id}>
          <span className="swap-who">
            <StoreMark storeId={row.store_id} />
            <span>
              <strong>
                {formatStore(row.store_id)}, pesanan {row.order_id}
              </strong>
              {note?.(row)}
            </span>
          </span>
          <WeekLane days={days} from={row.current_eta_date} to={row.proposed_eta_date} />
          <span className="swap-dates" aria-hidden="true">
            <ScheduleChange from={row.current_eta_date} to={row.proposed_eta_date} />
          </span>
        </li>
      ))}
    </ul>
  );
}
