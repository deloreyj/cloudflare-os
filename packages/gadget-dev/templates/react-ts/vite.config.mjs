import { resolve } from "node:path";
import react from "@vitejs/plugin-react";

const root = import.meta.dirname;
const outDir = resolve(root, ".gadget/dist");

const sharedBuild = {
  outDir,
  emptyOutDir: false,
  sourcemap: false,
  minify: "esbuild",
  target: "es2023",
  assetsInlineLimit: Number.MAX_SAFE_INTEGER,
};

export const clientConfig = {
  configFile: false,
  root,
  plugins: [react()],
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    ...sharedBuild,
    cssCodeSplit: false,
    lib: {
      entry: resolve(root, "src/client/main.tsx"),
      formats: ["es"],
    },
    rollupOptions: {
      output: {
        entryFileNames: "client.js",
        inlineDynamicImports: true,
      },
    },
  },
};

export const serverConfig = {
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
