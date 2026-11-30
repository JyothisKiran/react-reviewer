import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true },
  test: {
    // Pipeline tests run in Node. Component tests opt in with `// @vitest-environment jsdom`.
    environment: "node",
    setupFiles: ["./vitest.setup.ts"],
    exclude: ["**/node_modules/**", ".next/**", "evals/**", "e2e/**"],
    coverage: {
      provider: "v8",
      reporter: ["text"],
      exclude: ["lib/review/e2e-fake.ts", "e2e/**"],
      thresholds: {
        statements: 85,
        branches: 77,
        functions: 79,
        lines: 88,
      },
    },
  },
});
