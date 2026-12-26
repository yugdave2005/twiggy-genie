import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Load these with Node's own require instead of bundling them (PGlite ships a WASM file).
  serverExternalPackages: ["pg", "@electric-sql/pglite"],
  turbopack: {
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
  },
};

export default nextConfig;
