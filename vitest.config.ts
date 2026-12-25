import { defineConfig } from "vitest/config";

export default defineConfig({
  // The tests share one database, so files run one at a time.
  test: { fileParallelism: false, testTimeout: 30_000 },
});
