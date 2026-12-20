import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Terrain → 3D (experimental) · Image → 3D Print Toolkit",
};

export default function TerrainLayout({ children }: { children: ReactNode }) {
  return children;
}
