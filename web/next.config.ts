import path from "node:path";
import type { NextConfig } from "next";

// Built as static files (web/out) that the Revu Node server serves alongside its API.
const nextConfig: NextConfig = {
  output: "export",
  turbopack: {
    root: path.resolve("."),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
