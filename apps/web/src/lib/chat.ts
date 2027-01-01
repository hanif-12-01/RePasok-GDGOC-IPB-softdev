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

/** Percakapan yang sedang dibuka akun ini; dibuat baru bila belum ada. */
export function activeThread(userId: string): string {
  const current = read(THREAD + userId);
  if (current) return current;
  const fresh = crypto.randomUUID();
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
