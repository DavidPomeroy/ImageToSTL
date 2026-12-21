"use client";

import { useEffect } from "react";

/**
 * Registers the offline service worker (public/sw.js) in production builds.
 * The app shell — every route and its hashed assets — is then cached so the
 * tools keep working without a connection; the terrain tool still needs the
 * network for map / elevation tiles. Registration is skipped in dev (the SW
 * would cache HMR chunks) and on insecure origins (browsers block it).
 */
export default function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }
    const base = process.env.NEXT_PUBLIC_BASE_PATH || "";
    const secure =
      window.location.protocol === "https:" ||
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1";
    if (!secure) return;

    const register = () => {
      navigator.serviceWorker
        .register(`${base}/sw.js`, { scope: `${base}/` })
        .catch(() => {
          /* offline support is optional — ignore registration failures */
        });
    };
    if (document.readyState === "complete") register();
    else {
      window.addEventListener("load", register, { once: true });
      return () => window.removeEventListener("load", register);
    }
  }, []);
  return null;
}
