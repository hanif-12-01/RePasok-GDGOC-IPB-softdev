// Yang tinggal di tab hanya penunjuk percakapan aktif dan tulisan yang belum terkirim.
// Isi percakapan selalu dibaca dari server.
const THREAD = "repasok:thread:";
const DRAFT = "repasok:draft:";

function read(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null; // penyimpanan dibatasi
  }
}

function write(key: string, value: string) {
  try {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch {
    /* percakapan tetap tersimpan di server */
  }
}

/** randomUUID tidak tersedia jika ponsel mengakses server lokal melalui HTTP. */
export function newThreadId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

/** Percakapan yang sedang dibuka akun ini; dibuat baru bila belum ada. */
export function activeThread(userId: string): string {
  const current = read(THREAD + userId);
  if (current) return current;
  const fresh = newThreadId();
  write(THREAD + userId, fresh);
  return fresh;
}

export const openThread = (userId: string, thread: string) => write(THREAD + userId, thread);
export const readDraft = (thread: string) => read(DRAFT + thread) ?? "";
export const writeDraft = (thread: string, text: string) => write(DRAFT + thread, text);

/** Dipanggil saat masuk: percakapan dimulai baru, riwayatnya tetap di server. */
export function forgetChat() {
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith("repasok:")) sessionStorage.removeItem(key);
    }
  } catch {
    /* tab privat */
  }
}
