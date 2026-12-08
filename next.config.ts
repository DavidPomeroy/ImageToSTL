import type { NextConfig } from "next";

// The GitHub Pages deploy sets NEXT_PUBLIC_BASE_PATH=/ImageToSTL. Local dev and
// a plain `npx serve out` stay at the site root.
const nextConfig: NextConfig = {
  output: "export",
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || "",
  trailingSlash: true,
};

export default nextConfig;
