import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Text → 3D Name Sign · Image → 3D Print Toolkit",
};

export default function TextLayout({ children }: { children: ReactNode }) {
  return children;
}
