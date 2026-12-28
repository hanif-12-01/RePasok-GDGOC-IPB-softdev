"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import "@/components/app.css";
import { Logo } from "@/components/Logo";
import { ErrorNotice } from "@/components/Notice";
import { apiMutate } from "@/lib/api-client";
import { appFont } from "@/lib/font";
import { useAction } from "@/lib/hooks";
import { afterLogin } from "@/lib/navigation";
import type { Me } from "@/lib/types";

export function LoginScreen() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const login = useAction();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void login.run("login", async () => {
      const me = await apiMutate<Me>(
        "POST",
        "/auth/login",
        { username, password },
        { anonymous: true }
      );
      const requested = new URLSearchParams(window.location.search).get("lanjut");
      window.location.assign(afterLogin(requested, me.role));
    });
  }

  return (
    <div className={`app login ${appFont.className}`}>
      <main id="konten">
        <Link href="/" className="brand" aria-label="RePasok, ke halaman depan">
          <Logo on="light" />
        </Link>
        <form onSubmit={handleSubmit}>
          <h1>Masuk</h1>
          <p>Akun Anda menentukan layar yang terbuka.</p>
          <ErrorNotice error={login.error} />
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
            {login.busy ? "Memeriksa…" : "Masuk"}
          </button>
        </form>
        <p className="muted">Akun dibuat oleh pengelola. Belum ada pendaftaran sendiri.</p>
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
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/landing/v3/closing.webp" alt="" width={2000} height={1080} />
      </aside>
    </div>
  );
}
