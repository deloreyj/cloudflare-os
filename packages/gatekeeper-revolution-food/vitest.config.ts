import { cloudflareTest } from "@cloudflare/vitest-pool-workers";
import capnwebValidate from "capnweb-validate/vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    capnwebValidate(),
    cloudflareTest({
      main: "./src/worker.ts",
      miniflare: {
        durableObjects: {
          TEST_CACHE: { className: "RevolutionMenuCache", useSQLite: true },
          TEST_FACET: { className: "RevolutionGatekeeper", useSQLite: true },
        },
        compatibilityDate: "2026-02-02",
        compatibilityFlags: ["allow_irrevocable_stub_storage"],
      },
    }),
  ],
  test: {
    include: ["__tests__/*.test.ts"],
    deps: {
      optimizer: {
        ssr: { enabled: true, include: ["node-html-parser"] },
      },
    },
  },
});
