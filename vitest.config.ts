import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": root,
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    setupFiles: ["./tests/setup-env.ts"],
    testTimeout: 15_000,
    // Integration tests share one PostgreSQL database. Running files one at a
    // time keeps settings and provider state from leaking between suites.
    fileParallelism: false,
  },
});
