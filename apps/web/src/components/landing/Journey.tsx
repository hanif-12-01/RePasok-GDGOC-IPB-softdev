"use client";

// Pembuka dan cerita enam langkah di satu dunia 3D. Guliran halaman menentukan langkah dan adegannya;
// keputusan di langkah kelima diambil pengunjung dan menentukan langkah keenam.
import { useCallback, useMemo, useState, type CSSProperties, type ReactNode } from "react";

import { Icon } from "@/components/Icon";
import { DAYS, SCENARIOS, SHOPS, dayState, type Schedule } from "@/lib/landing";
import { AFTER, BEATS, BEFORE, DUE_A, DUE_B, EMPTY_DAY, HERO, NEAR, PAIRS, STEPS, about, worldAt, type IslandId } from "./story";
import { useStage } from "./useStage";
import { useStory } from "./useStory";
import { WorldStage, type Still } from "./WorldStage";
import styles from "./journey.module.css";

const PEOPLE = [
  { who: "Toko A", ask: `Kiriman Anda maju dari hari ke-${DUE_A} ke hari ke-${DUE_B}. Setuju?`, yes: "Setujui", no: "Tolak", done: "Setuju" },
  { who: "Toko B", ask: `Kiriman Anda mundur dari hari ke-${DUE_B} ke hari ke-${DUE_A}. Stok tetap aman. Setuju?`, yes: "Setujui", no: "Tolak", done: "Setuju" },
  { who: "Distributor", ask: "Kedua toko setuju. Sahkan jadwal baru?", yes: "Sahkan", no: "Tolak", done: "Disahkan" },
] as const;
const PEAK = Math.max(...SHOPS.A.closing.awal, ...SHOPS.B.closing.awal);
const STILLS: Still[] = ["awal", "masalah", "agen", "tukar", "putusan"];

/** Stok akhir hari kedua toko selama tujuh hari. */
function Week({ schedule, day }: { schedule: Schedule; day: number }) {
  return (
    <div className={styles.week}>
      {(["A", "B"] as const).map((shop) => {
        const now = dayState(shop, schedule, day);
        return (
          <div key={shop} role="group" aria-label={`Stok akhir hari Toko ${shop}`}>
            <p>
              <strong>Toko {shop}</strong>
              <span data-risk={now.risk}>
                {now.empty ? "Rak kosong" : now.over ? `Lebih ${now.over} unit dari isi rak` : `Sisa ${now.units} unit`}
              </span>
            </p>
            <ol>
              {DAYS.map((d) => {
                const { units, empty, over } = dayState(shop, schedule, d);
                const due = d === SHOPS[shop].arrival[schedule];
                return (
                  <li key={d} data-now={d === day} data-later={d > day} data-empty={empty} data-over={over > 0} style={{ "--isi": units / PEAK } as CSSProperties}>
                    <i aria-hidden="true" />
                    <b>{units}</b>
                    <small>{due ? "Tiba" : `H${d}`}</small>
                  </li>
                );
              })}
            </ol>
          </div>
        );
      })}
    </div>
  );
}

function Start() {
  return (
    <table className={styles.facts}>
      <thead>
        <tr><th scope="col">Toko</th><th scope="col">Stok</th><th scope="col">Terjual</th><th scope="col">Kiriman</th></tr>
      </thead>
      <tbody>
        {(["A", "B"] as const).map((id) => (
          <tr key={id}>
            <th scope="row">Toko {id}</th>
            <td>{SHOPS[id].stock} unit</td>
            <td>{SHOPS[id].demand} per hari</td>
            <td><b>Hari ke-{SHOPS[id].arrival.awal}</b></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Jejak kerja agen; tiap baris selesai satu per satu. */
function Trail({ beat }: { beat: number }) {
  const tests = PAIRS[0].proposed.scenarios;
  const rows: { did: string; got: string }[] = [
    { did: "Membaca stok, penjualan, dan jadwal Toko A", got: `Stok habis pada hari ke-${EMPTY_DAY}` },
    { did: "Mencari toko dengan barang, jumlah, dan distributor yang sama", got: PAIRS.map((pair) => `Toko ${pair.partner}`).join(" dan ") },
    { did: "Menghitung ulang stok tujuh hari setelah ditukar", got: "Keduanya aman" },
    { did: `Menguji ${tests.length} kemungkinan keterlambatan`, got: "Tetap aman, walau kedua kiriman terlambat sehari" },
    { did: "Memilih pasangan", got: `Toko B, karena kelebihan ${BEFORE.excessPartner} unitnya ikut teratasi` },
  ];
  return (
    <ol className={styles.trail}>
      {rows.map(({ did, got }, i) => (
        <li key={did} data-state={i < beat ? "done" : i === beat ? "now" : "next"}>
          <i aria-hidden="true">{i <= beat && <Icon name="check" size={15} />}</i>
          <span>{did}</span>
          <strong>{got}</strong>
        </li>
      ))}
    </ol>
  );
}

function Swap() {
  return (
    <div className={styles.swap}>
      {(["A", "B"] as const).map((id) => (
        <p key={id}>
          <strong>Toko {id}</strong>
          <s>Hari ke-{SHOPS[id].arrival.awal}</s>
          <Icon name="arrow" size={18} />
          <b>Hari ke-{SHOPS[id].arrival.usulan}</b>
        </p>
      ))}
      <small>Barangnya sama, jumlahnya tetap {SCENARIOS.qty} unit. Hanya harinya yang bertukar.</small>
    </div>
  );
}

function Decide({ votes, setVotes }: { votes: boolean[]; setVotes: (votes: boolean[]) => void }) {
  const refused = votes.indexOf(false);
  const over = refused >= 0 || votes.length === PEOPLE.length;
  return (
    <div className={styles.decide}>
      <ol>
        {PEOPLE.map(({ who, done }, i) => (
          <li key={who} data-state={votes[i] === false ? "no" : votes[i] ? "yes" : i === votes.length && !over ? "now" : "next"}>
            <i aria-hidden="true"><Icon name={votes[i] === false ? "close" : votes[i] ? "check" : "user"} size={17} /></i>
            <strong>{who}</strong>
            <span>{votes[i] === false ? "Menolak" : votes[i] ? done : over ? "Tidak dimintai" : i === votes.length ? "Giliran Anda" : "Menunggu"}</span>
          </li>
        ))}
      </ol>
      <div className={styles.ask} aria-live="polite">
        {over ? (
          <>
            <p>
              <strong>{refused < 0 ? "Jadwal baru berlaku." : `${PEOPLE[refused].who} menolak.`}</strong>{" "}
              {refused < 0 ? "Semua pihak sudah setuju." : "Usulan berhenti dan jadwal awal tetap dipakai."}
            </p>
            <div data-js>
              <button type="button" onClick={() => setVotes([])}><Icon name="refresh" size={17} /> Ulangi</button>
            </div>
          </>
        ) : (
          <>
            <p><strong>Anda sebagai {PEOPLE[votes.length].who}.</strong> {PEOPLE[votes.length].ask}</p>
            <div data-js>
              <button type="button" data-main onClick={() => setVotes([...votes, true])}><Icon name="check" size={17} /> {PEOPLE[votes.length].yes}</button>
              <button type="button" onClick={() => setVotes([...votes, false])}><Icon name="close" size={17} /> {PEOPLE[votes.length].no}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Result({ beat, approved, setVotes }: { beat: number; approved: boolean; setVotes: (votes: boolean[]) => void }) {
  const end = approved ? AFTER : BEFORE;
  return (
    <div className={styles.result}>
      <div role="group" aria-label="Bandingkan keputusan" data-js>
        <button type="button" aria-pressed={approved} onClick={() => setVotes([true, true, true])}>Disetujui</button>
        <button type="button" aria-pressed={!approved} onClick={() => setVotes([true, false])}>Ditolak</button>
      </div>
      <Week schedule={approved ? "usulan" : "awal"} day={beat + 1} />
      <dl>
        <div data-good={!end.shortageA}><dt>Kekurangan di Toko A</dt><dd>{end.shortageA} unit</dd></div>
        <div data-good={!end.excessPartner}><dt>Kelebihan di Toko B</dt><dd>{end.excessPartner} unit</dd></div>
      </dl>
    </div>
  );
}

/** Pembuka (tulisannya dari server) diikuti cerita; panggungnya satu dan tetap di tempat. */
export function Journey({ children }: { children: ReactNode }) {
  const stage = useStage("dunia");
  const { at, listRef } = useStory(BEATS, stage.reduced, true);
  const [votes, setVotes] = useState<boolean[]>([]);
  const [picked, setPicked] = useState<IslandId | null>(null);
  const step = at?.step ?? -1;
  const beat = at?.beat ?? 0;
  // belum memutuskan: langkah hasil memperlihatkan yang terjadi bila disetujui
  const approved = !votes.includes(false);
  const beatOf = (i: number) => (!at || i < step ? BEATS[i] - 1 : i > step ? 0 : beat);

  const world = useMemo(() => (step < 0 ? HERO : worldAt(step, beat, approved)), [step, beat, approved]);
  const pick = useCallback((id: IslandId | null) => setPicked((now) => (now === id ? null : id)), []);
  const chosen = step < 0 ? picked : null;
  const still: Still = step < 0 ? "pembuka" : step === 5 ? (approved ? "setuju" : "tolak") : STILLS[step];
  const day = step === 1 || step === 5 ? beat + 1 : null;

  const texts = [
    { title: "Satu gudang, dua toko, dua tanggal kirim.", text: "Gudang mengirim barang yang sama ke tiap toko. Tanggalnya sudah ditetapkan sejak awal." },
    { title: "Toko A kehabisan. Toko B kebanyakan.", text: `Rak Toko A kosong mulai hari ke-${EMPTY_DAY}, padahal kirimannya baru tiba hari ke-${DUE_A}. Di Toko B, barang datang melebihi isi rak.` },
    { title: "Agen memeriksa semua kemungkinan.", text: "Anda cukup meminta “Amankan Toko A”. Agen membaca data, mencari pasangan, lalu menghitung dampaknya." },
    { title: "Agen mengusulkan tukar tanggal.", text: "Kiriman Toko A maju, kiriman Toko B mundur." },
    { title: "Keputusannya tetap di tangan manusia.", text: "Jadwal tidak berubah sebelum kedua toko setuju dan distributor mengesahkan. Coba putuskan sendiri." },
    approved
      ? { title: "Kedua toko aman selama seminggu.", text: "Dengan jadwal baru, rak Toko A tidak pernah kosong dan barang Toko B muat di raknya." }
      : { title: "Ditolak, jadi jadwal awal tetap.", text: "Agen tidak bisa memaksa. Toko A tetap kehabisan dan Toko B tetap kelebihan sampai ada usulan lain." },
  ];
  const details = [
    <Start key="0" />,
    <Week key="1" schedule="awal" day={beatOf(1) + 1} />,
    <Trail key="2" beat={beatOf(2)} />,
    <Swap key="3" />,
    <Decide key="4" votes={votes} setVotes={setVotes} />,
    <Result key="5" beat={beatOf(5)} approved={approved} setVotes={setVotes} />,
  ];

  return (
    <div className={styles.journey} data-step={step} data-beat={beat}>
      <WorldStage
        stage={stage}
        world={world}
        focus={chosen ? NEAR[chosen] : null}
        still={still}
        onPick={step < 0 ? pick : undefined}
        alt="Kepulauan kecil berisi gudang distributor dengan dermaga, Toko A, Toko B, dan Toko C"
      >
        {day && <p className={styles.day}>Hari ke-<b>{day}</b></p>}
        {chosen && (
          <div className={styles.about} role="status">
            <strong>{about(chosen).title}</strong>
            {about(chosen).lines.map((line) => <p key={line}>{line}</p>)}
            <button type="button" aria-label="Tutup keterangan" onClick={() => setPicked(null)}><Icon name="close" size={18} /></button>
          </div>
        )}
        {step >= 0 && <p className={styles.sample}>Simulasi dengan data contoh</p>}
      </WorldStage>

      <div className={styles.flow}>
        <section className={styles.hero} id="atas" data-surface="light" aria-labelledby="judul">
          {children}
        </section>
        <section id="cara-kerja" data-surface="light" aria-labelledby="judul-cara">
          <h2 id="judul-cara" className={styles.hidden}>Cara kerja RePasok</h2>
          <ol className={styles.steps} ref={listRef}>
            {STEPS.map((label, i) => (
              <li key={label} id={i === 4 ? "simulasi" : undefined} data-active={i === step}>
                <div className={styles.step}>
                  <p className={styles.label}>{label}</p>
                  <h3>{texts[i].title}</h3>
                  <p>{texts[i].text}</p>
                  {details[i]}
                </div>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
