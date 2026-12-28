const PATHS: Record<string, string> = {
  "/antrean": "M4 6h16M4 12h10M4 18h13",
  "/usulan": "M4 8h13l-3-3M20 16H7l3 3",
  "/riwayat": "M12 7v5l3 2M4.5 12a7.5 7.5 0 1 0 2.4-5.5M4 4v4h4",
  "/kondisi-toko": "M4 20V10M10 20V5M16 20v-8M21 20H3",
};

export function NavIcon({ href }: { href: string }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path d={PATHS[href]} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
