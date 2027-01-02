import { defineConfig } from "@playwright/test";

// The API and the notification worker read DATABASE_URL and SMTP_URL from the shell or the root .env.
// The database must be migrated and Mailpit running (docs/operations/README.md, e2e). The API sends
// texts as mails to Mailpit, and trusts X-Forwarded-For from the tests (helpers.ts, someAddress).
export default defineConfig({
  testDir: "./tests/e2e",
  // Each spec waits for four or five mails (sign-up and school codes) to pass the outbox and Mailpit,
  // since a club now needs a STAGE admin and an approved application (UC-30). The longest took 22 s
  // locally, close to the 30 s default.
  timeout: 60_000,
  use: { browserName: "chromium", viewport: { width: 390, height: 844 } },
  webServer: [
    { command: "node apps/api/dist/main.js", url: "http://127.0.0.1:8080/actuator/health", env: { PORT: "8080", HOST: "127.0.0.1", SMS_PROVIDER: "mail", TRUST_PROXY: "127.0.0.1" }, timeout: 60000 },
    { command: "node apps/api/dist/worker.js", wait: { stdout: /Started \d+ loops/ }, timeout: 60000 },
    ...["web", "studio"].map((app, index) => ({
      command: "pnpm --filter @stage/" + app + " start",
      url: "http://127.0.0.1:" + (3000 + index),
      timeout: 90000,
    })),
  ],
});
