import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  distDir:
    process.env.NODE_ENV === "development" && process.env.E2E_FAKE_GEMINI === "1"
      ? ".next-e2e"
      : ".next",
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  serverExternalPackages: [
    "@typescript-eslint/parser",
    "@typescript-eslint/eslint-plugin",
    "eslint-plugin-react-hooks",
    "eslint-plugin-jsx-a11y",
  ],
  // lib/review/prompt.ts reads these with fs at request time, so ship them with the route.
  outputFileTracingIncludes: {
    "/api/review": ["./prompts/*.md"],
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
