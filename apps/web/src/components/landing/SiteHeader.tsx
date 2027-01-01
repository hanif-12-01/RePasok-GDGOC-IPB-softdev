"use client";

import { useEffect, useState } from "react";

import { Logo } from "@/components/Logo";

import { MobileMenu } from "./MobileMenu";
import styles from "./hero.module.css";

export const NAV = [
  { href: "#cara-kerja", label: "Cara kerja" },
  { href: "#fitur", label: "Fitur" },
  { href: "#aplikasi", label: "Aplikasi" },
];

/** Header menempel; warnanya mengikuti bagian di bawahnya dan tautan bagian aktif ditandai. */
export function SiteHeader() {
  const [here, setHere] = useState<{ id: string; surface: string }>({ id: "", surface: "light" });

  useEffect(() => {
    // Jalur tipis di bawah header. Bila dua bagian menyentuhnya, yang dipakai yang lebih atas.
    const touching = new Set<Element>();
    const watch = new IntersectionObserver(
      (entries) => {
        for (const { isIntersecting, target } of entries) touching[isIntersecting ? "add" : "delete"](target);
        const first = [...touching].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0];
        if (first instanceof HTMLElement) setHere({ id: first.id, surface: first.dataset.surface ?? "light" });
      },
      { rootMargin: "-74px 0px -82% 0px" },
    );
    for (const section of document.querySelectorAll("[data-surface]")) {
      if (section.tagName !== "HEADER") watch.observe(section);
    }
    return () => watch.disconnect();
  }, []);

  return (
    <header className={styles.header} data-tone={here.surface}>
      <div className={styles.bar}>
        <a href="#utama" className={styles.brand}>
          <Logo on="auto" />
        </a>
        <nav className={styles.nav} aria-label="Navigasi utama">
          {NAV.map((item) => (
            <a key={item.href} href={item.href} aria-current={item.href === `#${here.id}` ? "location" : undefined}>
              {item.label}
            </a>
          ))}
        </nav>
        <MobileMenu items={NAV} current={here.id} />
        <a href="/login" className={styles.login}>
          Masuk
        </a>
        <a href="#simulasi" className={styles.cta}>
          Coba simulasi
        </a>
      </div>
    </header>
  );
}
