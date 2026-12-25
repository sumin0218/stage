import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  use: { browserName: "chromium", viewport: { width: 390, height: 844 } },
  webServer: [
    { command: "node apps/api/dist/main.js", url: "http://127.0.0.1:8080/actuator/health", env: { PORT: "8080", HOST: "127.0.0.1" }, timeout: 60000 },
    ...["web", "studio"].map((app, index) => ({
      command: "pnpm --filter @stage/" + app + " start",
      url: "http://127.0.0.1:" + (3000 + index),
      timeout: 90000,
    })),
  ],
});
