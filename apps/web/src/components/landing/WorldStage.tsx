"use client";

// Panggung dunia 3D: gambar diam lebih dulu, lalu kanvas WebGL bila perangkatnya sanggup.
import { useEffect, useRef, type ReactNode } from "react";

import { DUE_A, DUE_B, type IslandId, type Pin, type Pose, type World } from "./story";
import places from "../../../public/landing/dunia/titik.json";
import type { Stage } from "./useStage";
import type { PinId, WorldHandle } from "./worldScene";
import styles from "./journey.module.css";

const ISLANDS: IslandId[] = ["gudang", "A", "B", "C"];
const CARDS = [
  { id: "kartuA", owner: "A", day: DUE_A },
  { id: "kartuB", owner: "B", day: DUE_B },
] as const;

export type Still = keyof typeof places;

function Label({ pin }: { pin: Pin }) {
  return (
    <>
      <strong>{pin.name}</strong>
      {pin.note && <span>{pin.note}</span>}
    </>
  );
}

export function WorldStage({ stage, world, focus, still, alt, onPick, children }: {
  stage: Stage;
  world: World;
  focus: Pose | null;
  still: Still;
  alt: string;
  /** Diisi bila pulau boleh dipilih. */
  onPick?: (id: IslandId | null) => void;
  children?: ReactNode;
}) {
  const host = useRef<HTMLDivElement>(null);
  const pins = useRef(new Map<PinId, HTMLElement | null>());
  const handle = useRef<WorldHandle | null>(null);
  const latest = useRef({ world, focus, onPick });
  const { show, ready, hydrated, onStatus } = stage;

  useEffect(() => {
    latest.current = { world, focus, onPick };
    handle.current?.set(world, focus);
  }, [world, focus, onPick]);

  useEffect(() => {
    if (!show) return;
    let gone = false;
    const wide = window.matchMedia("(min-width: 901px)");
    import("./worldScene")
      .then(({ mountWorld }) => {
        if (gone || !host.current) return;
        handle.current = mountWorld(host.current, {
          onStatus,
          onPick: (id) => latest.current.onPick?.(id),
          pin: (id) => pins.current.get(id) ?? null,
          wide: () => wide.matches,
        });
        handle.current.set(latest.current.world, latest.current.focus);
      })
      .catch(() => !gone && onStatus("failed"));
    return () => {
      gone = true;
      handle.current?.dispose();
      handle.current = null;
      onStatus("loading");
    };
  }, [show, onStatus]);

  const spots = places[still] as Record<string, { x: number; y: number }>;
  const hold = (id: PinId) => (element: HTMLElement | null) => void pins.current.set(id, element);
  // gambar diam: letaknya dari berkas; kanvas: letaknya ditulis adegan tiap bingkai
  const place = (id: string) => (ready ? undefined : { left: `${spots[id].x * 100}%`, top: `${spots[id].y * 100}%`, transform: "none" });

  return (
    <div className={styles.stage} ref={stage.ref} data-stage-3d={ready} data-free={world.free}>
      <div className={styles.still} data-hidden={ready}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/landing/dunia/${still}.webp`} width={1200} height={900} alt={alt} fetchPriority="high" />
      </div>
      {show && <div className={styles.canvas} ref={host} data-ready={ready} aria-hidden="true" />}

      <div className={styles.pins} data-over={ready ? "canvas" : "still"}>
        {ISLANDS.map((id) => {
          const pin = world.pins[id];
          return (
            <div key={id} className={styles.pin} ref={hold(id)} style={place(id)} data-id={id} data-shown={Boolean(pin)}>
              {pin &&
                (onPick ? (
                  <button type="button" data-js data-tone={pin.tone} aria-pressed={focus !== null && still === "pembuka"} onClick={() => onPick(id)}>
                    <Label pin={pin} />
                  </button>
                ) : (
                  <p data-tone={pin.tone}><Label pin={pin} /></p>
                ))}
            </div>
          );
        })}
        {CARDS.map(({ id, owner, day }) => {
          const other = owner === "A" ? "kartuB" : "kartuA";
          return (
            <div key={id} className={`${styles.pin} ${styles.date}`} ref={hold(id)} data-shown={world.cards}
              style={place(!ready && world.swapped && spots[id].x === spots[owner].x ? other : id)}>
              <p data-moved={world.swapped}><small>Kirim</small><b>Hari {day}</b></p>
            </div>
          );
        })}
      </div>

      {children}
      {hydrated && (
        <button type="button" className={styles.mode} onClick={() => stage.switch3d(!stage.wants3d || stage.failed)}>
          {!stage.wants3d ? "Aktifkan 3D" : stage.failed ? "Coba 3D lagi" : "Tampilan ringan"}
        </button>
      )}
    </div>
  );
}
