import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "client"),
      "@shared": path.resolve(__dirname, "shared"),
    },
  },
  test: { include: ["tests/**/*.test.ts", "client/**/*.spec.ts"], testTimeout: 20_000, hookTimeout: 60_000 },
});
