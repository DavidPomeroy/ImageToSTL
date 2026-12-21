import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { PrintProfileProvider } from "@/components/ProfileProvider";
import ServiceWorkerRegistrar from "@/components/ServiceWorkerRegistrar";
import ToastHost from "@/components/Toast";
import "./globals.css";

// Content-Security-Policy for the static export. GitHub Pages cannot send
// response headers, so the policy ships as a <meta http-equiv> tag (which
// covers every directive except frame-ancestors / report-uri). Next's static
// export inlines its hydration data and components use inline style
// attributes, so scripts/styles need 'unsafe-inline'; everything else is
// locked to this origin plus the four third-party terrain hosts. Only applied
// in production builds — `next dev` needs eval and websockets for HMR.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://tile.openstreetmap.org",
  "font-src 'self'",
  "connect-src 'self' https://nominatim.openstreetmap.org https://overpass-api.de https://overpass.kumi.systems https://s3.amazonaws.com",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-src 'none'",
].join("; ");

// Self-hosted display fonts (SIL Open Font License). next/font/local handles
// hashing, preload and the GitHub Pages base path — no Google Fonts requests.
const pacifico = localFont({
  src: "./fonts/Pacifico-Regular.ttf",
  weight: "400",
  display: "swap",
  preload: false,
  variable: "--font-pacifico",
});
const lobster = localFont({
  src: "./fonts/Lobster-Regular.ttf",
  weight: "400",
  display: "swap",
  preload: false,
  variable: "--font-lobster",
});
const anton = localFont({
  src: "./fonts/Anton-Regular.ttf",
  weight: "400",
  display: "swap",
  preload: false,
  variable: "--font-anton",
});
const bebas = localFont({
  src: "./fonts/BebasNeue-Regular.ttf",
  weight: "400",
  display: "swap",
  preload: false,
  variable: "--font-bebas",
});

export const metadata: Metadata = {
  title: "Image → 3D Print Toolkit",
  description:
    "Turn images, text and maps into slicer-ready 3MF / STL for FDM printing — multi-colour plates, lithophanes, badges, labels, coasters, frames, boxes, drawers and terrain. Everything runs in your browser.",
  applicationName: "Image → 3D Print Toolkit",
  // Next does not prefix metadata-manifest URLs with the base path, so add it
  // explicitly (GitHub Pages deploys under /ImageToSTL/).
  manifest: `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/manifest.webmanifest`,
};

export const viewport: Viewport = {
  themeColor: "#09090b",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${pacifico.variable} ${lobster.variable} ${anton.variable} ${bebas.variable}`}
    >
      <head>
        {process.env.NODE_ENV === "production" && (
          <meta httpEquiv="Content-Security-Policy" content={CSP} />
        )}
      </head>
      <body className="antialiased">
        <PrintProfileProvider>
          {children}
          <ToastHost />
          <ServiceWorkerRegistrar />
        </PrintProfileProvider>
      </body>
    </html>
  );
}
