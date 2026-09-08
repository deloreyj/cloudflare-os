import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { pruneKumoCss } from "./prune-kumo-css.mjs";

/** Create independent client/server builds for a local TypeScript/React gadget. */
export function createGadgetBuild({ root, pruneCss = false }) {
  const outDir = resolve(root, ".gadget/dist");

  const sharedBuild = {
    outDir,
    emptyOutDir: false,
    sourcemap: false,
    minify: "esbuild",
    target: "es2023",
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
  };

  const clientConfig = {
    configFile: false,
    root,
    plugins: [react(), ...(pruneCss ? [pruneKumoCss()] : []), gadgetSizeLimit()],
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      ...sharedBuild,
      cssCodeSplit: false,
      rollupOptions: {
        // The client is an executable app, so enable full app minification and
        // tree-shaking. The server retains library mode to preserve its exports.
        input: resolve(root, "src/client/main.tsx"),
        output: {
          entryFileNames: "client.js",
          inlineDynamicImports: true,
        },
      },
    },
  };

  const serverConfig = {
    plugins: [gadgetSizeLimit()],
    configFile: false,
    root,
    build: {
      ...sharedBuild,
      lib: {
        entry: resolve(root, "src/server/index.ts"),
        formats: ["es"],
      },
      rollupOptions: {
        external: ["cloudflare:workers"],
        output: {
          entryFileNames: "server.js",
          inlineDynamicImports: true,
        },
      },
    },
  };

  return { clientConfig, serverConfig };
}

/** Enforce the Workshop per-file limit on every generated JavaScript module. */
export function gadgetSizeLimit(limit = 512 * 1024) {
  return {
    name: "gadget-size-limit",
    generateBundle(_options, bundle) {
      for (const item of Object.values(bundle)) {
        if (item.type === "chunk" && item.code.length > limit) {
          this.error(`${item.fileName} exceeds the gadget file limit: ${item.code.length} > ${limit} UTF-16 code units.`);
        }
      }
    },
  };
}
