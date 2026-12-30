"use client";

import { useEffect, useRef, useState } from "react";

// Tombol resmi Google Identity Services. Peramban hanya meneruskan ID token; server yang memeriksa.
const SCRIPT = "https://accounts.google.com/gsi/client";

interface GoogleId {
  initialize(options: { client_id: string; callback: (result: { credential: string }) => void }): void;
  renderButton(parent: HTMLElement, options: Record<string, string | number>): void;
}

declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
  }
}

export function GoogleButton({
  clientId,
  text,
  onCredential,
}: {
  clientId: string;
  text: "signin_with" | "signup_with";
  onCredential: (credential: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const handler = useRef(onCredential);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    handler.current = onCredential;
  });

  useEffect(() => {
    let cancelled = false;
    function draw() {
      const parent = box.current;
      if (cancelled || !parent || !window.google) return;
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: (result) => handler.current(result.credential),
      });
      parent.replaceChildren();
      window.google.accounts.id.renderButton(parent, {
        theme: "outline",
        size: "large",
        shape: "pill",
        text,
        locale: "id",
        // Tombol Google menerima lebar 200–400 px.
        width: Math.min(400, Math.max(200, parent.clientWidth)),
      });
    }

    if (window.google) {
      draw();
      return;
    }
    let script = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT}"]`);
    if (!script) {
      script = document.createElement("script");
      script.src = SCRIPT;
      script.async = true;
      document.head.appendChild(script);
    }
    const fail = () => {
      script.remove();
      setFailed(true);
    };
    script.addEventListener("load", draw);
    script.addEventListener("error", fail);
    return () => {
      cancelled = true;
      script.removeEventListener("load", draw);
      script.removeEventListener("error", fail);
    };
  }, [clientId, text]);

  return (
    <>
      <div ref={box} className="google-button" />
      {failed && <p className="muted">Tombol Google tidak bisa dimuat. Periksa koneksi lalu muat ulang halaman.</p>}
    </>
  );
}
