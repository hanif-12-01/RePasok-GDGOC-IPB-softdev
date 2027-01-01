"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import "@/components/app.css";
import { GoogleButton } from "@/components/GoogleButton";
import { Icon } from "@/components/Icon";
import { Logo } from "@/components/Logo";
import { ErrorNotice } from "@/components/Notice";
import { apiMutate, toApiError } from "@/lib/api-client";
import { forgetChat } from "@/lib/chat";
import { appFont } from "@/lib/font";
import { useAction, useResource } from "@/lib/hooks";
import { afterLogin } from "@/lib/navigation";
import type { GoogleConfig, GoogleResult, Me } from "@/lib/types";

type Mode = "masuk" | "daftar";

function openApp({ role }: Me) {
  forgetChat();
  const requested = new URLSearchParams(window.location.search).get("lanjut");
  window.location.assign(afterLogin(requested, role));
}

export function LoginScreen() {
  const [mode, setMode] = useState<Mode>("masuk");
  const [username, setUsername] = useState("");
  const [reveal, setReveal] = useState(false);
  const [password, setPassword] = useState("");
  const [waiting, setWaiting] = useState<string | null>(null);
  const [unregistered, setUnregistered] = useState(false);
  const google = useResource<GoogleConfig>("/auth/google");
  const login = useAction();
  const clientId = google.data?.enabled ? google.data.client_id : null;

  function choose(next: Mode) {
    setMode(next);
    setReveal(false);
    setWaiting(null);
    setUnregistered(false);
    login.clear();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setUnregistered(false);
    void login.run("login", async () => {
      const me = await apiMutate<Me>("POST", "/auth/login", { username, password }, { anonymous: true });
      openApp(me);
    });
  }

  function handleGoogle(credential: string) {
    setWaiting(null);
    setUnregistered(false);
    void login.run("google", async () => {
      try {
        const result = await apiMutate<GoogleResult>(
          "POST",
          "/auth/google",
          { credential, intent: mode === "daftar" ? "register" : "login" },
          { anonymous: true }
        );
        if (result.session) openApp(result.session);
        else setWaiting(result.email);
      } catch (error) {
        // Belum punya akun: arahkan ke pendaftaran, bukan sekadar menolak.
        if (toApiError(error).payload.code !== "ACCOUNT_NOT_REGISTERED") throw error;
        setMode("daftar");
        setUnregistered(true);
      }
    });
  }

  return (
    <div className={`app login ${appFont.className}`}>
      <main id="konten">
        <Link href="/" className="brand" aria-label="RePasok, ke halaman depan">
          <Logo on="light" />
        </Link>
        {clientId && (
          <div className="segmented login-mode" role="group" aria-label="Sudah atau belum punya akun">
            <button type="button" aria-pressed={mode === "masuk"} onClick={() => choose("masuk")}>
              Sudah punya akun
            </button>
            <button type="button" aria-pressed={mode === "daftar"} onClick={() => choose("daftar")}>
              Daftar baru
            </button>
          </div>
        )}
        <div className="login-body">
          <h1>{mode === "masuk" ? "Masuk" : "Daftar"}</h1>
          <p>
            {mode === "masuk"
              ? "Gunakan akun distributor atau akun toko Anda."
              : "Pakai Gmail. Admin gudang menyetujui dan menentukan toko Anda."}
          </p>
          <ErrorNotice error={login.error} />
          {unregistered && (
            <p className="login-note" role="alert">
              Akun Gmail itu belum terdaftar. Daftar dulu lewat tombol di bawah.
            </p>
          )}
          {waiting && (
            <p className="login-note" role="status">
              <strong>Menunggu persetujuan.</strong> {waiting} sudah terdaftar. Setelah admin gudang menyetujui,
              masuk lewat tombol Google.
            </p>
          )}
          {mode === "masuk" && (
            <form onSubmit={handleSubmit}>
              <label className="field">
                <span>Nama pengguna</span>
                <input
                  name="username"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </label>
              <div className="field password">
                <label htmlFor="sandi">Kata sandi</label>
                <input
                  name="password"
                  id="sandi"
                  type={reveal ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button type="button" aria-label={reveal ? "Sembunyikan sandi" : "Lihat sandi"}
                  onClick={() => setReveal(!reveal)}><Icon name={reveal ? "hidden" : "eye"} /></button>
              </div>
              <button type="submit" className="primary" disabled={login.busy !== null}>
                {login.busy === "login" ? "Memeriksa…" : "Masuk"}
              </button>
            </form>
          )}
          {clientId && (
            <>
              {mode === "masuk" && <p className="login-or">atau</p>}
              <GoogleButton
                key={mode}
                clientId={clientId}
                text={mode === "masuk" ? "signin_with" : "signup_with"}
                onCredential={handleGoogle}
              />
              {login.busy === "google" && <p role="status">Memeriksa…</p>}
            </>
          )}
        </div>
      </main>
      <aside aria-labelledby="judul-akun">
        <img src="/landing/dunia/pembuka.webp" alt="" width="1200" height="900" />
        <h2 id="judul-akun">Satu jadwal, keputusan bersama.</h2>
        <dl>
          <div>
            <dt>Akun admin gudang</dt>
            <dd>Papan kiriman semua toko, perintah untuk agen, dan pengesahan jadwal.</dd>
          </div>
          <div>
            <dt>Akun toko</dt>
            <dd>Usulan jadwal untuk dijawab dan catatan stok toko sendiri.</dd>
          </div>
        </dl>
      </aside>
    </div>
  );
}
