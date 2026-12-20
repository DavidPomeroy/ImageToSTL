import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Drawers → 3D · Image → 3D Print Toolkit",
};

export default function DrawersLayout({ children }: { children: ReactNode }) {
  return children;
}
