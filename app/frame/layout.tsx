import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Frame → 3D · Image → 3D Print Toolkit",
};

export default function FrameLayout({ children }: { children: ReactNode }) {
  return children;
}
