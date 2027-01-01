// Isi cerita landing: apa yang tampil di dunia 3D pada tiap langkah. Tanpa three.js, jadi aman untuk render server.
// Semua angka stok berasal dari simulator (lib/landing-scenarios.json).
import { SCENARIOS, SHOPS, dayState, totals, type Schedule } from "@/lib/landing";

export type IslandId = "gudang" | "A" | "B" | "C";
export type Tone = "aman" | "risiko" | "kritis" | "netral";

/** Kamera: titik yang dilihat (x, y, z model), setengah lebar dan tinggi yang harus masuk, arah, dan ketinggian. */
export type Pose = { look: [number, number, number]; half: [number, number]; turn: number; lift: number };

export type Pin = { name: string; note?: string; tone: Tone };

export type World = {
  pose: Pose;
  /** Kapal berkeliling di pembuka, lalu mengikuti jadwal selama cerita. */
  free: boolean;
  pins: Partial<Record<IslandId, Pin>>;
  /** Kartu tanggal. `swapped` memindahkannya ke toko pasangannya. */
  cards: boolean;
  swapped: boolean;
  stock: { A: number; B: number; C: number };
  /** Kapal pembawa kiriman tiap toko sudah sampai atau masih di gudang. */
  arrived: { A: boolean; B: boolean };
  routes: IslandId[];
  glow: Partial<Record<IslandId, Tone>>;
  scan: boolean;
};

const { ab, ac } = SCENARIOS.cases;
export const BEFORE = totals(ab, "baseline");
export const AFTER = totals(ab, "proposed");
export const DUE_A = SHOPS.A.arrival.awal;
export const DUE_B = SHOPS.B.arrival.awal;
export const EMPTY_DAY = SHOPS.A.closing.awal.indexOf(0) + 1;
export const PAIRS = [ab, ac];

export const POSES = {
  hero: { look: [0.1, 0.1, 0.2], half: [10.0, 6.4], turn: 13, lift: 33 },
  awal: { look: [0.5, -0.4, 0.3], half: [9.8, 5.8], turn: 8, lift: 36 },
  masalah: { look: [5.4, -1.7, 0.9], half: [5.3, 4.3], turn: -3, lift: 28 },
  agen: { look: [1.4, 1.0, 0.4], half: [8.9, 6.0], turn: 20, lift: 42 },
  tukar: { look: [5.3, -1.5, 1.1], half: [5.5, 4.4], turn: 5, lift: 27 },
  putusan: { look: [4.9, -1.7, 1.0], half: [5.8, 4.6], turn: -2, lift: 33 },
  hasil: { look: [3.9, -1.3, 0.6], half: [6.9, 5.2], turn: 10, lift: 35 },
} satisfies Record<string, Pose>;

/** Kamera mendekat ke pulau yang dipilih di pembuka. */
export const NEAR: Record<IslandId, Pose> = {
  gudang: { look: [-3.6, 1.8, 0.9], half: [5.6, 3.9], turn: 12, lift: 30 },
  A: { look: [3.6, -3.8, 0.9], half: [3.4, 2.7], turn: 2, lift: 26 },
  B: { look: [7.3, 1.5, 0.9], half: [3.4, 2.7], turn: -6, lift: 26 },
  C: { look: [2.5, 6.5, 0.9], half: [3.3, 2.6], turn: 6, lift: 30 },
};

export const STEPS = ["Kondisi awal", "Masalah", "Agen memeriksa", "Tukar jadwal", "Keputusan", "Hasil"] as const;
/** Adegan tiap langkah: hari demi hari, tiap alat agen, tiap tahap hasil. */
export const BEATS = [2, DUE_A - 1, 5, 2, 1, 7] as const;

const start = { A: SHOPS.A.stock, B: SHOPS.B.stock, C: ac.partnerStock };
const closing = (schedule: Schedule, day: number) => ({
  A: SHOPS.A.closing[schedule][day - 1],
  B: SHOPS.B.closing[schedule][day - 1],
  C: ac.baseline.closing.partner[day - 1],
});

function stores(schedule: Schedule, day: number) {
  const shops = (["A", "B"] as const).map((id) => ({ id, ...dayState(id, schedule, day) }));
  return {
    pins: Object.fromEntries(
      shops.map(({ id, units, over, empty }) => [
        id,
        {
          name: `Toko ${id}`,
          note: empty ? "Rak kosong" : over ? `Lebih ${over} unit` : `Stok ${units} unit`,
          tone: empty ? "kritis" : over ? "risiko" : "aman",
        } satisfies Pin,
      ]),
    ) as World["pins"],
    glow: Object.fromEntries(
      shops.map(({ id, over, empty }) => [id, empty ? "kritis" : over ? "risiko" : "aman"]),
    ) as World["glow"],
    stock: closing(schedule, day),
  };
}

const GUDANG: Pin = { name: "Gudang distributor", tone: "netral" };
const quiet = { free: false, cards: false, swapped: false, routes: [], glow: {}, scan: false, arrived: { A: false, B: false } };

export const HERO: World = {
  ...quiet,
  pose: POSES.hero,
  free: true,
  stock: start,
  pins: {
    gudang: GUDANG,
    A: { name: "Toko A", tone: "netral" },
    B: { name: "Toko B", tone: "netral" },
    C: { name: "Toko C", tone: "netral" },
  },
};

/** Keadaan dunia pada satu adegan. `approved` adalah keputusan pengunjung di simulasi. */
export function worldAt(step: number, beat: number, approved: boolean): World {
  const today: World["pins"] = {
    A: { name: "Toko A", note: `Stok ${start.A} unit`, tone: "netral" },
    B: { name: "Toko B", note: `Stok ${start.B} unit`, tone: "netral" },
  };
  switch (step) {
    case 0:
      return { ...quiet, pose: POSES.awal, stock: start, cards: true, pins: { gudang: GUDANG, ...today }, routes: beat > 0 ? ["A", "B"] : ["B"] };
    case 1: {
      const day = beat + 1;
      return { ...quiet, pose: POSES.masalah, cards: true, ...stores("awal", day), arrived: { A: false, B: day >= DUE_B } };
    }
    case 2:
      return {
        ...quiet,
        pose: POSES.agen,
        stock: start,
        scan: beat < 4,
        pins: {
          gudang: { name: "Agen RePasok", note: beat < 4 ? "Memeriksa" : "Selesai", tone: "aman" },
          A: { name: "Toko A", note: `Habis hari ke-${EMPTY_DAY}`, tone: "kritis" },
          B: { name: "Toko B", note: beat >= 4 ? "Dipilih" : beat >= 2 ? "Cocok" : undefined, tone: beat >= 2 ? "aman" : "netral" },
          C: { name: "Toko C", note: beat >= 2 ? "Cocok" : undefined, tone: beat >= 2 && beat < 4 ? "aman" : "netral" },
        },
        routes: beat === 0 ? ["A"] : beat < 4 ? ["B", "C"] : ["B"],
        glow: beat === 0 ? { A: "kritis" } : beat < 4 ? { A: "kritis", B: "aman", C: "aman" } : { A: "kritis", B: "aman" },
      };
    case 3:
      return { ...quiet, pose: POSES.tukar, stock: start, cards: true, swapped: beat > 0, pins: today, glow: beat > 0 ? { A: "aman", B: "aman" } : {} };
    case 4:
      return { ...quiet, pose: POSES.putusan, stock: start, cards: true, swapped: true, pins: today };
    default: {
      const day = beat + 1;
      const schedule: Schedule = approved ? "usulan" : "awal";
      return {
        ...quiet,
        pose: POSES.hasil,
        cards: true,
        swapped: approved,
        ...stores(schedule, day),
        arrived: { A: day >= SHOPS.A.arrival[schedule], B: day >= SHOPS.B.arrival[schedule] },
      };
    }
  }
}

/** Keterangan pulau yang dipilih di pembuka. */
export function about(id: IslandId): { title: string; lines: string[] } {
  if (id === "gudang")
    return { title: "Gudang distributor", lines: [`Mengirim ${SCENARIOS.qty} unit barang yang sama ke tiap toko.`, "Yang bisa ditukar hanya hari kirimnya."] };
  const shop = id === "C" ? { stock: ac.partnerStock, demand: ac.partnerDemand, due: ac.baseline.arrivalDay.partner }
    : { stock: SHOPS[id].stock, demand: SHOPS[id].demand, due: SHOPS[id].arrival.awal };
  return {
    title: `Toko ${id}`,
    lines: [`Stok ${shop.stock} unit, terjual ${shop.demand} unit per hari.`, `Kirimannya tiba hari ke-${shop.due}.`],
  };
}
