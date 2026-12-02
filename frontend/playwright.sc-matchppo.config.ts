import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/sc-matchppo-browser",
  outputDir: "./test-results/sc-matchppo",
  timeout: 90000,
  expect: { timeout: 15000 },
  workers: 1,
  fullyParallel: false,
  use: {
    baseURL: "http://127.0.0.1:3126",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: {
      ...(process.env.OPERATIONS_BROWSER_EXECUTABLE
        ? { executablePath: process.env.OPERATIONS_BROWSER_EXECUTABLE }
        : {}),
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    },
  },
  projects: [
    { name: "desktop-1440", use: { viewport: { width: 1440, height: 900 } } },
    { name: "desktop-1920", use: { viewport: { width: 1920, height: 1080 } } },
    { name: "desktop-2560", use: { viewport: { width: 2560, height: 1440 } } },
    { name: "mobile-390", use: { viewport: { width: 390, height: 844 } } },
  ],
  webServer: {
    command:
      "node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port 3126",
    url: "http://127.0.0.1:3126/login",
    timeout: 120000,
    env: {
      NEXT_PUBLIC_SKIP_AUTH: "false",
      NEXT_PUBLIC_API_BASE_URL: "",
      API_PROXY_URL: "",
      CNC_BUILD_DIR: ".next-sc-browser",
    },
  },
});
