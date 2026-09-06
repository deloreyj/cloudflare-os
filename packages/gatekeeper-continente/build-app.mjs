import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const packageDirectory = resolve(fileURLToPath(import.meta.url), "..");
for (let mode of ["account", "cart"]) {
  execFileSync("pnpm", ["exec", "vite", "build", "-c", "vite.app.config.ts", "--mode", mode], {
    cwd: packageDirectory,
    stdio: "inherit",
  });
}
