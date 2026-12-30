"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import "@/components/app.css";
import { GoogleButton } from "@/components/GoogleButton";
import { Logo } from "@/components/Logo";
import { ErrorNotice } from "@/components/Notice";
import { apiMutate, toApiError } from "@/lib/api-client";
import { appFont } from "@/lib/font";
import { useAction, useResource } from "@/lib/hooks";
import { afterLogin } from "@/lib/navigation";
import type { GoogleConfig, GoogleResult, Me, Role } from "@/lib/types";

type Mode = "masuk" | "daftar";

function openApp(role: Role) {
  const requested = new URLSearchParams(window.location.search).get("lanjut");
  window.location.assign(afterLogin(requested, role));
}

export function LoginScreen() {
  const [mode, setMode] = useState<Mode>("masuk");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [waiting, setWaiting] = useState<string | null>(null);
  const [unregistered, setUnregistered] = useState(false);
  const google = useResource<GoogleConfig>("/auth/google");
  const login = useAction();
  const clientId = google.data?.enabled ? google.data.client_id : null;

  function choose(next: Mode) {
    setMode(next);
    setWaiting(null);
    setUnregistered(false);
    login.clear();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setUnregistered(false);
    void login.run("login", async () => {
      const me = await apiMutate<Me>("POST", "/auth/login", { username, password }, { anonymous: true });
      openApp(me.role);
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
        if (result.session) openApp(result.session.role);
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
      {/* foto yang sama dengan pembuka di halaman depan */}
      <picture className="login-photo">
        <source media="(max-width: 599px)" srcSet="/landing/hero/hp.webp" width={1024} height={1536} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/landing/hero/desktop.webp" alt="" width={1536} height={1024} />
      </picture>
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
              ? "Akun Anda menentukan layar yang terbuka."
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
              <label className="field">
                <span>Kata sandi</span>
                <input
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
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
        <h2 id="judul-akun">Satu alamat, dua ruang kerja.</h2>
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
