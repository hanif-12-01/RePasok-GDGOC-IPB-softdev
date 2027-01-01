"use client";

import { useMemo, useState, type CSSProperties } from "react";

import { DAYS, SCENARIOS, SHOPS, dayState, lateLabel, totals, type Schedule, type ShopKey } from "@/lib/landing";
import { NetworkStage } from "./NetworkStage";
import { CheckIcon } from "./icons";
import { HOME, NODES, arrivals, describe, type Chips, type Mode, type NodeId, type Pose, type Stock, type Trip } from "./network";
import stageStyles from "./stage.module.css";
import styles from "./tour.module.css";
import { useStage } from "./useStage";
import { useStory } from "./useStory";

const { ab, ac } = SCENARIOS.cases;
const PAIRS = [ab, ac];
const EMPTY_DAY = SHOPS.A.closing.awal.indexOf(0) + 1; // hari pertama rak A habis
const DUE = SHOPS.A.arrival.awal;
const before = totals(ab, "baseline");
/** Skala batang stok: sama untuk kedua toko supaya bisa dibandingkan. */
const PEAK = Math.max(...SHOPS.A.closing.awal, ...SHOPS.B.closing.awal);
const CHECKS = ["Distributor sama", "Barang sama", `Sama-sama ${SCENARIOS.qty} unit`, "Jadwal bisa diubah"];
const TESTS = ab.proposed.scenarios.length;
const PEOPLE = [
  { who: "Toko A", wait: "Meninjau", done: "Setuju" },
  { who: "Toko B", wait: "Meninjau", done: "Setuju" },
  { who: "Distributor", wait: "Menunggu toko", done: "Disahkan" },
];

const LABELS = ["Masalah", "Cari pasangan", "Uji rencana", "Ajukan"];
/** Jumlah adegan tiap langkah: hari sampai sebelum kiriman tiba, tiap syarat dicek, tiap uji, lalu tiap persetujuan. */
const BEATS = [DUE - 1, 2 * CHECKS.length + 1, TESTS + 2, PEOPLE.length + 2] as const;

const TODAY: Stock = {
  A: { units: SHOPS.A.stock, capacity: SHOPS.A.capacity },
  B: { units: SHOPS.B.stock, capacity: SHOPS.B.capacity },
};
const stockOn = (schedule: Schedule, day: number): Stock => ({
  A: { units: SHOPS.A.closing[schedule][day - 1], capacity: SHOPS.A.capacity },
  B: { units: SHOPS.B.closing[schedule][day - 1], capacity: SHOPS.B.capacity },
});

type Scene = {
  title: string;
  text: string;
  mode: Mode;
  pose: Pose;
  chips: Chips;
  pins: NodeId[];
  marks: NodeId[];
  alerts: NodeId[];
  routes: NodeId[];
  stock: Stock;
  trip: Trip;
};

const ALL: NodeId[] = ["warehouse", "A", "B", "C"];
const NEAR_A: Pose = { at: "A", blend: 0.6, zoom: 1.45 };
const NEAR_B: Pose = { at: "B", blend: 0.45, zoom: 1.35, turn: -6 };
const LOOK_B: Pose = { at: "B", blend: 0.35, zoom: 1.15, turn: 4 };
const LOOK_C: Pose = { at: "C", blend: 0.35, zoom: 1.15, turn: 9 };

/** Isi gambar pada satu adegan. Semua angkanya dari simulator. */
function sceneAt(step: number, beat: number): Scene {
  if (step === 0) {
    const day = beat + 1;
    const shops = (["A", "B"] as ShopKey[]).map((id) => ({ id, ...dayState(id, "awal", day) }));
    return {
      title: "Rak Toko A kosong sebelum kirimannya tiba.",
      text: `Stok Toko A habis di hari ke-${EMPTY_DAY}, tetapi kirimannya baru tiba di hari ke-${DUE}. Toko B malah menerima lebih dari isi raknya.`,
      mode: "awal",
      pose: NEAR_A,
      chips: Object.fromEntries(
        shops.map(({ id, units, over, empty, risk }) => [
          id,
          {
            day: SHOPS[id].arrival.awal,
            note: empty ? "Kosong" : over ? `Lebih ${over} unit` : `${units} unit`,
            tone: risk ? "risk" : "safe",
          },
        ]),
      ),
      pins: ["A", "B"],
      marks: ["A", "B"],
      alerts: shops.filter((shop) => shop.risk).map((shop) => shop.id),
      routes: [],
      stock: stockOn("awal", day),
      trip: "dock",
    };
  }
  if (step === 1) {
    const partner = beat <= CHECKS.length ? "B" : "C";
    const done = beat === BEATS[1] - 1;
    return {
      title: "Agen mencari toko yang bisa bertukar giliran.",
      text: "Toko lain dicek satu per satu. Yang cocok hanya toko dengan distributor, barang, dan jumlah kiriman yang sama.",
      mode: "awal",
      pose: done ? { ...HOME, turn: 9 } : partner === "B" ? LOOK_B : LOOK_C,
      chips: arrivals("awal"),
      pins: ALL,
      marks: done ? ["B", "C"] : [partner],
      alerts: ["A"],
      routes: done ? ["B", "C"] : [partner],
      stock: TODAY,
      trip: "dock",
    };
  }
  if (step === 2)
    return {
      title: "Barang tetap. Giliran kirim yang ditukar.",
      text: "Kiriman Toko A dimajukan, kiriman pasangannya dimundurkan. Stoknya dihitung ulang, juga bila truk terlambat sehari.",
      mode: "usulan",
      pose: NEAR_B,
      chips: arrivals("usulan"),
      pins: ALL,
      marks: ["A", "B"],
      alerts: [],
      routes: ["A", "B"],
      stock: stockOn("usulan", beat + 1),
      trip: "dock",
    };

  const agreed = Math.max(0, beat - 1);
  const valid = agreed === PEOPLE.length;
  const chips = arrivals("usulan");
  for (const [i, id] of (["A", "B"] as const).entries())
    if (valid) chips[id] = { day: chips[id]!.day, tone: "safe" };
    else if (agreed > i) chips[id] = { ...chips[id]!, note: "Setuju", tone: "safe" };
  return {
    title: beat === 0 ? "Usulan dikirim ke kedua toko." : "Usulan berhasil diajukan.",
    text: valid
      ? "Semua sudah setuju, jadi jadwal baru berlaku. Truk berangkat ke Toko A lebih dulu."
      : "Kedua toko melihat dampaknya ke stok masing-masing, lalu setuju atau menolak. Distributor mengesahkan paling akhir.",
    mode: valid ? "sah" : "usulan",
    pose: HOME,
    chips,
    pins: ["A", "B", "C"], // tempat label gudang dipakai tanda berhasil
    marks: ["A", "B"],
    alerts: [],
    routes: valid ? [] : ["A", "B"],
    stock: valid ? stockOn("usulan", SHOPS.A.arrival.usulan) : TODAY,
    trip: valid ? "go" : "dock",
  };
}

/** Stok kedua toko pada jadwal sekarang; harinya terisi satu per satu. */
function ProblemDetail({ beat }: { beat: number }) {
  const today = beat + 1;
  return (
    <div className={styles.problem}>
      {(["A", "B"] as const).map((shop) => (
        <div key={shop} className={styles.strip} role="group" aria-label={`Stok akhir hari Toko ${shop}`}>
          <p>
            <strong>Toko {shop}</strong>
            <span>
              {shop === "A" ? `kurang ${before.shortageA} unit` : `lebih ${before.excessPartner} unit dari isi rak`}
            </span>
          </p>
          {DAYS.map((d) => {
            const { units, empty, over } = dayState(shop, "awal", d);
            const due = d === SHOPS[shop].arrival.awal;
            return (
              <span
                key={d}
                data-shown={d === today}
                data-later={d > today}
                data-empty={empty}
                data-over={over > 0}
                data-due={due}
              >
                <small>{due ? "tiba" : `H${d}`}</small>
                <i aria-hidden="true" style={{ "--isi": units / PEAK } as CSSProperties} />
                <b>{units}</b>
              </span>
            );
          })}
        </div>
      ))}
      <p className={styles.same}>
        <strong>Kiriman keduanya sama: {SCENARIOS.qty} unit dari satu distributor.</strong> Yang perlu diubah hanya
        gilirannya.
      </p>
    </div>
  );
}

/** Giliran kirim kedua toko sebelum dan sesudah ditukar. */
function Swap({ label, done }: { label: string; done?: boolean }) {
  return (
    <div className={`${styles.swap} ${styles.extra}`} data-done={done}>
      <p>{label}</p>
      {(["A", "B"] as const).map((shop) => (
        <p key={shop}>
          <span>Toko {shop}</span>
          <b>hari ke-{SHOPS[shop].arrival.usulan}</b>
          <small>tadinya hari ke-{SHOPS[shop].arrival.awal}</small>
        </p>
      ))}
    </div>
  );
}

function CandidateDetail({ beat }: { beat: number }) {
  return (
    <>
      <p className={`${styles.need} ${styles.extra}`}>
        <span>Toko A menunggu kiriman</span>
        <b>hari ke-{DUE}</b>
      </p>
      <ul className={styles.candidates}>
        {PAIRS.map((pair, i) => {
          const checked = Math.min(Math.max(beat - i * CHECKS.length, 0), CHECKS.length);
          const match = checked === CHECKS.length;
          return (
            <li key={pair.partner} data-match={match}>
              <p>
                <strong>Toko {pair.partner}</strong>
                <em>{match ? "Cocok" : checked || i * CHECKS.length === beat ? "Dicek…" : "Menunggu"}</em>
              </p>
              <p className={`${styles.slot} ${styles.extra}`}>
                <small>Kirimannya</small>
                <b>hari ke-{pair.baseline.arrivalDay.partner}</b>
              </p>
              {CHECKS.map((check, n) => (
                <span key={check} data-done={n < checked}>
                  <CheckIcon />
                  {check}
                </span>
              ))}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function TestDetail({ beat }: { beat: number }) {
  const chosen = beat > TESTS;
  return (
    <>
      <Swap label="Giliran yang diuji" />
      <table className={styles.tests}>
        <thead>
          <tr>
            <th scope="col">Ditukar dengan</th>
            {ab.proposed.scenarios.map((s, i) => (
              <th key={i} scope="col">
                {lateLabel(s.lateA, s.latePartner, "Mitra")}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {PAIRS.map((pair) => (
            <tr key={pair.partner} data-chosen={chosen && pair === ab}>
              <th scope="row">Toko {pair.partner}</th>
              {pair.proposed.scenarios.map((s, i) => (
                <td key={i} data-done={i < beat}>
                  {s.safe && <CheckIcon />}
                  {s.safe ? "Aman" : "Berisiko"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className={styles.result} data-done={chosen}>
        <strong>Toko B dipilih.</strong> Kelebihan {before.excessPartner} unit di raknya ikut teratasi, di Toko C hanya{" "}
        {totals(ac, "baseline").excessPartner} unit.
      </p>
    </>
  );
}

function SubmitDetail({ beat }: { beat: number }) {
  const valid = beat > PEOPLE.length;
  return (
    <>
      <Swap label={valid ? "Jadwal yang berlaku" : "Jadwal yang diusulkan"} done={valid} />
      <ul className={styles.people}>
        {PEOPLE.map(({ who, wait, done }, i) => (
          <li key={who} data-done={beat > i + 1}>
            <strong>{who}</strong>
            <span>
              {beat > i + 1 && <CheckIcon />}
              {beat > i + 1 ? done : wait}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

const DETAILS = [ProblemDetail, CandidateDetail, TestDetail, SubmitDetail];

/**
 * Penjelasan tiap proses digulir ke bawah di kiri; panggung di kanan diam, memenuhi layar, dan mengikuti
 * proses yang sedang dibaca.
 */
export function GuidedSupplyTour() {
  const stage = useStage("tur");
  const { at, listRef } = useStory(BEATS, stage.reduced);
  const step = at?.step ?? 0;
  const beat = at?.beat ?? BEATS[0] - 1;
  // yang sudah lewat tetap lengkap, yang belum dibaca masih kosong
  const beatOf = (i: number) => (!at || i < step ? BEATS[i] - 1 : i > step ? 0 : beat);
  // Keterangan toko yang dipilih pada gambar; tertutup sampai pengunjung memilih label.
  const [picked, setPicked] = useState<NodeId | null>(null);
  const scene = useMemo(() => sceneAt(step, beat), [step, beat]);
  const info = picked ? describe(picked, scene.mode) : null;

  return (
    <div className={styles.tour} data-step={step} data-beat={beat}>
      <h2 id="judul-cara" className={styles.hidden}>
        Cara kerja RePasok
      </h2>

      <div className={styles.stageCol}>
        <NetworkStage
          stage={stage}
          pose={scene.pose}
          chips={scene.chips}
          pins={scene.pins}
          marks={scene.marks}
          alerts={scene.alerts}
          routes={scene.routes}
          stock={scene.stock}
          trip={scene.trip}
          paused={stage.reduced}
          selected={picked ?? undefined}
          onSelect={setPicked}
          alt={`Ilustrasi gudang distributor dan tiga toko: ${LABELS[step].toLowerCase()}`}
        >
          {step === 1 && (
            <p className={styles.instruction}>“Amankan Toko A” · Agen memeriksa {beat < CHECKS.length ? "Toko B" : "Toko C"}</p>
          )}
          {step === 2 && (
            <div className={styles.exchange} aria-label="Simulasi tukar jadwal">
              <span>Toko A</span><span>Toko B</span>
              <b>Hari ke-{SHOPS.B.arrival.awal}</b><b>Hari ke-{SHOPS.A.arrival.awal}</b>
            </div>
          )}
          {step === 0 && (
            <p className={stageStyles.badge} data-tone={scene.alerts.includes("A") ? "risk" : undefined}>
              Hari ke-{beat + 1}
            </p>
          )}
          {step === 3 && beat > 0 && (
            <p className={styles.sent}>
              <CheckIcon />
              {scene.mode === "sah" ? "Jadwal baru berlaku" : "Usulan berhasil diajukan"}
            </p>
          )}
          {scene.routes.length > 0 && <p className={styles.legend}>Alur informasi jadwal, bukan barang</p>}
        </NetworkStage>
        <div className={styles.info} aria-live="polite">
          {picked && info && (
            <div className={styles.card}>
              <p className={styles.who}>
                <strong>{NODES[picked].label}</strong>
                <em data-tone={info.tone}>{info.badge}</em>
                <button type="button" aria-label="Tutup keterangan" onClick={() => setPicked(null)}>
                  ×
                </button>
              </p>
              {info.lines.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          )}
        </div>
      </div>

      <ol className={styles.chapters} ref={listRef}>
        {LABELS.map((label, i) => {
          const own = beatOf(i);
          const { title, text } = sceneAt(i, own);
          const Detail = DETAILS[i];
          return (
            <li key={label} data-active={i === step}>
              <div className={styles.step}>
                <span className={styles.label}>0{i + 1} / 04 · {label}</span>
                <h3>{title}</h3>
                <p>{text}</p>
                <div className={styles.detail}>
                  <Detail beat={own} />
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
