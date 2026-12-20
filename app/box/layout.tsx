import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Box → 3D · Image → 3D Print Toolkit",
};

export default function BoxLayout({ children }: { children: ReactNode }) {
  return children;
}
