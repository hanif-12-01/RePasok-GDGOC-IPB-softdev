const ART: Record<string, string> = {
  "/antrean": "calendar",
  "/agen": "agent",
  "/usulan": "proposal",
  "/riwayat": "history",
  "/kondisi-toko": "store",
  "/akun": "profile",
};

export function NavIcon({ href, size = 32 }: { href: string; size?: number }) {
  return (
    // Setiap ilustrasi memakai gradien di dalam berkas SVG yang sama.
    // eslint-disable-next-line @next/next/no-img-element
    <img className="nav-art" width={size} height={size} alt="" src={`/operasional.svg#${ART[href]}`} />
  );
}
