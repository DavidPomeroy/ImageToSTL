import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Label → 3D · Image → 3D Print Toolkit",
};

export default function LabelLayout({ children }: { children: ReactNode }) {
  return children;
}
