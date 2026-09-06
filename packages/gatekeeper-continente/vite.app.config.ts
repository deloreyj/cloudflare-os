import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const packageDirectory = dirname(fileURLToPath(import.meta.url));

function emitAccountApp(mode: string): Plugin {
  return {
    name: "emit-account-app",
    closeBundle() {
      let inputName = mode === "cart" ? "cart" : "index";
      let html = readFileSync(resolve(packageDirectory, `dist-app/app/${inputName}.html`), "utf8");
      let output = resolve(packageDirectory, mode === "cart"
        ? "src/generated/cart-configurator.txt"
        : "src/generated/account-app.txt");
      let contents = "<!-- Generated from packages/gatekeeper-continente/app. Do not edit. -->\n" + html;
      if (existsSync(output) && readFileSync(output, "utf8") === contents) return;
      mkdirSync(dirname(output), { recursive: true });
      writeFileSync(output, contents);
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [viteSingleFile(), emitAccountApp(mode)],
  build: {
    outDir: "dist-app",
    emptyOutDir: true,
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
    rollupOptions: { input: mode === "cart" ? "app/cart.html" : "app/index.html" },
  },
}));
