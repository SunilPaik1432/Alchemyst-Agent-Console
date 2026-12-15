import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:3100";
export default defineConfig({
  testDir: "./e2e",
  workers: 1, // The supplied server supports one active socket.
  use: { baseURL, viewport: { width: 1440, height: 960 }, trace: "retain-on-failure" },
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 3100",
    url: baseURL,
    reuseExistingServer: !process.env.CI,
  },
});
