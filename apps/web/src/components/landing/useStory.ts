"use client";

// Cerita demo mengikuti guliran ke bawah: blok penjelasan yang sedang lewat menentukan langkahnya,
// dan seberapa jauh blok itu sudah digulir menentukan adegannya.
import { useEffect, useRef, useState } from "react";

const HOLD = 1.25; // adegan selesai lebih awal, sisa gulirannya untuk membaca hasilnya

/** `beats[i]` adalah jumlah adegan pada langkah ke-i. Dengan `intro`, langkah -1 berarti ceritanya belum dimulai. */
export function useStory(beats: readonly number[], reduced: boolean, intro = false) {
  const listRef = useRef<HTMLOListElement>(null);
  // null: render server atau tanpa JavaScript, semua langkah tampil dengan isi lengkap
  const [at, setAt] = useState<{ step: number; beat: number } | null>(null);

  useEffect(() => {
    let frame = 0;
    function read() {
      frame = 0;
      const items = [...listRef.current!.children] as HTMLElement[];
      const blocks = items.map((item) => item.firstElementChild as HTMLElement);
      // batas atas area baca: di bawah header, di ponsel juga di bawah panggung
      const top = parseFloat(getComputedStyle(blocks[0]).scrollMarginTop) || 73;
      const area = window.innerHeight - top;
      let step = intro ? -1 : 0;
      items.forEach((item, i) => {
        if (item.getBoundingClientRect().top <= top + area * 0.45) step = i;
      });
      if (step < 0) {
        blocks.forEach((block) => block.style.setProperty("--maju", "0"));
        setAt((now) => (now?.step === -1 ? now : { step: -1, beat: 0 }));
        return;
      }
      // blok yang menempel: adegannya berjalan selama ia ditahan. Blok yang tidak menempel (layar pendek):
      // berjalan saat ia naik, dan selesai sebelum judulnya masuk ke bawah panggung.
      const held = items[step].offsetHeight - blocks[step].offsetHeight;
      const span = held || area * 0.45;
      const done = ((held ? top : top + span) - items[step].getBoundingClientRect().top) / span;
      const inside = Math.min(Math.max(done * HOLD, 0), 1);
      const beat = reduced ? beats[step] - 1 : Math.min(beats[step] - 1, Math.floor(inside * beats[step]));
      blocks.forEach((block, i) => block.style.setProperty("--maju", String(i < step ? 1 : i > step ? 0 : inside)));
      setAt((now) => (now?.step === step && now.beat === beat ? now : { step, beat }));
    }
    const queue = () => {
      frame ||= requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
    };
  }, [beats, reduced, intro]);

  return { at, listRef };
}
