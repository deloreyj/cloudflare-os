import { cloudflareTest } from "@cloudflare/vitest-plugin";
import capnwebValidate from "capnweb-validate/vite";
import { defineConfig } from "vitest/config";
import deployed from "./cloudflare.config.ts";

const { compatibilityDate, compatibilityFlags } = deployed.worker;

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
        compatibilityDate,
        compatibilityFlags,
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
