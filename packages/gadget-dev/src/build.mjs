#!/usr/bin/env node
import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import { build } from "vite";
import { pathToFileURL } from "node:url";
const { clientConfig, serverConfig } = await import(pathToFileURL(resolve(process.cwd(), "vite.config.mjs")).href);

const watch = process.argv.includes("--watch");
await rm(resolve(process.cwd(), ".gadget/dist"), { recursive: true, force: true });

const withWatch = config => watch
  ? { ...config, build: { ...config.build, watch: {} } }
  : config;

const results = [];
results.push(await build(withWatch(clientConfig)));
results.push(await build(withWatch(serverConfig)));

if (watch) {
  const close = async () => {
    await Promise.all(results.map(result => result.close()));
    process.exit();
  };
  process.once("SIGINT", () => void close());
  process.once("SIGTERM", () => void close());
}
