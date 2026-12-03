import { defineConfig } from "@playwright/test";
const baseURL = process.env.SC_MATCHPPO_AIMS_ORIGIN;
if (!baseURL)
  throw new Error(
    "Set SC_MATCHPPO_AIMS_ORIGIN to the integrated AIMS frontend. This suite never substitutes fixtures.",
  );
export default defineConfig({
  testDir: "./tests/sc-matchppo-live",
  outputDir: "./test-results/sc-matchppo-live",
  timeout: 600000,
  workers: 1,
  use: {
    baseURL,
    viewport: { width: 1440, height: 900 },
    trace: "off",
    screenshot: "only-on-failure",
    ...(process.env.SC_MATCHPPO_AUTH_STATE
      ? { storageState: process.env.SC_MATCHPPO_AUTH_STATE }
      : {}),
    ...(process.env.OPERATIONS_BROWSER_EXECUTABLE
      ? {
          launchOptions: {
            executablePath: process.env.OPERATIONS_BROWSER_EXECUTABLE,
          },
        }
      : {}),
  },
});
