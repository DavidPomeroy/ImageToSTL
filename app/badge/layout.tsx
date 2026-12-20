import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Badge → 3D · Image → 3D Print Toolkit",
};

export default function BadgeLayout({ children }: { children: ReactNode }) {
  return children;
}
