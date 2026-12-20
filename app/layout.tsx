import type { Metadata } from "next";
import localFont from "next/font/local";
import { PrintProfileProvider } from "@/components/ProfileProvider";
import ToastHost from "@/components/Toast";
import "./globals.css";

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
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${pacifico.variable} ${lobster.variable} ${anton.variable} ${bebas.variable}`}
    >
      <body className="antialiased">
        <PrintProfileProvider>
          {children}
          <ToastHost />
        </PrintProfileProvider>
      </body>
    </html>
  );
}
