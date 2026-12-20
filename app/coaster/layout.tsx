import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Coaster → 3D · Image → 3D Print Toolkit",
};

export default function CoasterLayout({ children }: { children: ReactNode }) {
  return children;
}
