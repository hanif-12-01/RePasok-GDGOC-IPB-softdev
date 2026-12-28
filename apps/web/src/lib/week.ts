const DAY_MS = 86_400_000;
const weekday = new Intl.DateTimeFormat("id-ID", { weekday: "short", timeZone: "UTC" });

const parse = (iso: string) => new Date(`${iso}T00:00:00Z`);

export function addDays(iso: string, days: number): string {
  return new Date(parse(iso).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

/** Tanggal hari ini menurut perangkat, sebagai YYYY-MM-DD. */
export function today(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/** Tujuh hari mulai hari ini; mulai dari tanggal terawal bila ada yang jatuh di luar minggu ini. */
export function weekFor(dates: string[]): string[] {
  const start = today();
  const end = addDays(start, 6);
  const inside = dates.every((date) => date >= start && date <= end);
  const first = inside ? start : [...dates].sort()[0];
  return Array.from({ length: 7 }, (_, index) => addDays(first, index));
}

export function dayParts(iso: string): { weekday: string; day: number } {
  const date = parse(iso);
  return { weekday: weekday.format(date), day: date.getUTCDate() };
}
