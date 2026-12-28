import { formatStore } from "@/lib/format";
import type { Tone } from "@/lib/labels";

/** Lambang toko: huruf terakhir namanya. Warna mengikuti risiko, teks risikonya selalu ditulis di dekatnya. */
export function StoreMark({ storeId, tone = "neutral" }: { storeId: string; tone?: Tone }) {
  return (
    <span className="mark" data-tone={tone} aria-hidden="true">
      {formatStore(storeId).slice(-1).toUpperCase()}
    </span>
  );
}
