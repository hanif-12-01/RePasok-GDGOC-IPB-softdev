"use client";

import { useMemo, useState } from "react";

import { DAYS, SCENARIOS, SHOPS, lateLabel, totals } from "@/lib/landing";
import { NetworkStage } from "./NetworkStage";
import { CheckIcon } from "./icons";
import { HOME, NODES, arrivals, describe, type Mode, type NodeId, type Pose } from "./network";
import stageStyles from "./stage.module.css";
import styles from "./tour.module.css";
import { useStage } from "./useStage";

const { ab, ac } = SCENARIOS.cases;
const PAIRS = [ab, ac];
const EMPTY_DAY = SHOPS.A.closing.awal.indexOf(0) + 1; // hari pertama rak A habis
const DUE = SHOPS.A.arrival.awal;
const before = totals(ab, "baseline");
// Gambar pada langkah pertama menunjukkan satu hari yang sama: rak A sudah kosong, rak B sudah kelebihan.
const SHOWN_DAY = EMPTY_DAY;

type Chapter = { title: string; text: string; pose: Pose; marks: NodeId[]; routes: NodeId[] };

const CHAPTERS: Chapter[] = [
  {
    title: "Masalah",
    text: `Rak Toko A kosong pada akhir H${EMPTY_DAY}, padahal kirimannya baru tiba H${DUE}. Toko B justru menerima lebih dari isi raknya.`,
    pose: { at: "A", blend: 0.6, zoom: 1.45 },
    marks: ["A", "B"],
    routes: [],
  },
  {
    title: "Cari pasangan",
    text: "Agen mencari pesanan yang setara: distributor, produk, dan jumlahnya sama, dan jadwalnya masih boleh diubah.",
    pose: { ...HOME, turn: 9 },
    marks: ["B", "C"],
    routes: ["B", "C"],
  },
  {
    title: "Uji rencana",
    text: `Tiap pasangan dihitung pada ${ab.proposed.scenarios.length} kemungkinan keterlambatan. B dipilih karena mencegah kelebihan ${before.excessPartner} unit, sedangkan C ${totals(ac, "baseline").excessPartner} unit.`,
    pose: { at: "B", blend: 0.45, zoom: 1.35, turn: -6 },
    marks: ["A", "B"],
    routes: ["A", "B"],
  },
  {
    title: "Ajukan",
    text: "Hasilnya disimpan sebagai draf. Toko A dan Toko B menyetujui, lalu distributor mengesahkan. Sampai itu, jadwal lama tetap berlaku.",
    pose: HOME,
    marks: ["A", "B"],
    routes: [],
  },
];

/** Stok tujuh hari kedua toko pada jadwal sekarang, dibaca sekali pandang. */
function ProblemDetail() {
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
            const units = SHOPS[shop].closing.awal[d - 1];
            const due = d === SHOPS[shop].arrival.awal;
            return (
              <span
                key={d}
                data-shown={d === SHOWN_DAY}
                data-empty={units === 0}
                data-over={units > SHOPS[shop].capacity}
                data-due={due}
              >
                <small>{due ? "tiba" : `H${d}`}</small>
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

function CandidateDetail() {
  return (
    <ul className={styles.candidates}>
      {PAIRS.map((pair) => (
        <li key={pair.partner}>
          <strong>Toko {pair.partner}</strong>
          <span>
            {pair.partnerStock} dari {pair.partnerCapacity} unit · kiriman {SCENARIOS.qty} unit tiba H
            {pair.baseline.arrivalDay.partner}
          </span>
        </li>
      ))}
    </ul>
  );
}

function TestDetail() {
  return (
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
          <tr key={pair.partner}>
            <th scope="row">Toko {pair.partner}</th>
            {pair.proposed.scenarios.map((s, i) => (
              <td key={i} data-label={lateLabel(s.lateA, s.latePartner, pair.partner)}>
                {s.safe && <CheckIcon />}
                {s.safe ? "Aman" : "Berisiko"}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SubmitDetail() {
  return (
    <div className={styles.submit}>
      <ul>
        {["Toko A", "Toko B", "Distributor"].map((who) => (
          <li key={who}>
            <strong>{who}</strong>
            <span>Menunggu</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Satu panggung, empat langkah, seluruhnya muat dalam satu layar. */
export function GuidedSupplyTour() {
  const stage = useStage("tur");
  const [active, setActive] = useState(0);
  // Keterangan toko yang dipilih pada gambar; tertutup sampai pengunjung memilih label.
  const [picked, setPicked] = useState<NodeId | null>(null);
  const chapter = CHAPTERS[active];
  const mode: Mode = active < 2 ? "awal" : "usulan";
  const info = picked ? describe(picked, mode) : null;

  const chips = useMemo(() => arrivals(mode), [mode]);
  const pins = useMemo<NodeId[]>(() => (active === 0 ? ["A", "B"] : ["warehouse", "A", "B", "C"]), [active]);
  const stock = useMemo(
    () =>
      active === 0
        ? {
            A: { units: SHOPS.A.closing.awal[SHOWN_DAY - 1], capacity: SHOPS.A.capacity },
            B: { units: SHOPS.B.closing.awal[SHOWN_DAY - 1], capacity: SHOPS.B.capacity },
          }
        : undefined,
    [active],
  );

  return (
    <div className={styles.tour} data-active={active}>
      <h2 id="judul-cara" className={styles.title}>
        Rak Toko A kosong sebelum kirimannya tiba.
      </h2>

      <div className={styles.controls} role="group" aria-label="Langkah demo" data-js>
        {CHAPTERS.map((item, i) => (
          <button
            key={item.title}
            type="button"
            aria-label={`Bab ${i + 1}: ${item.title}`}
            aria-current={i === active ? "step" : undefined}
            onClick={() => setActive(i)}
          >
            <b>{i + 1}</b> {item.title}
          </button>
        ))}
      </div>

      <ol className={styles.chapters}>
        {CHAPTERS.map((item, i) => (
          <li key={item.title} data-active={i === active}>
            <h3>{item.title}</h3>
            <p>{item.text}</p>
          </li>
        ))}
      </ol>

      <div className={styles.show}>
        <NetworkStage
          stage={stage}
          pose={chapter.pose}
          chips={chips}
          pins={pins}
          marks={chapter.marks}
          routes={chapter.routes}
          stock={stock}
          paused={stage.reduced}
          selected={picked ?? undefined}
          onSelect={setPicked}
          alt={`Ilustrasi jaringan pasokan, bab ${active + 1}: ${chapter.title}`}
        >
          <p className={stageStyles.badge}>
            {active === 0 ? `Jadwal awal · akhir H${SHOWN_DAY}` : active === 1 ? "Jadwal awal" : active === 2 ? "Usulan · sedang diuji" : "Masih draf · belum disetujui"}
          </p>
          {chapter.routes.length > 0 && (
            <p className={styles.legend}>Alur informasi jadwal, bukan barang</p>
          )}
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
        <div className={styles.detail} key={active}>
          {active === 0 && <ProblemDetail />}
          {active === 1 && <CandidateDetail />}
          {active === 2 && <TestDetail />}
          {active === 3 && <SubmitDetail />}
        </div>
      </div>
    </div>
  );
}
