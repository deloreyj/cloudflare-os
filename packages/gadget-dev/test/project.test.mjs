import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { test } from "node:test";
import {
  hashFiles,
  normalizeWorkshopUrl,
  readManifest,
  reconcileFiles,
  resolveProjectFile,
} from "../src/project.mjs";

const execFileAsync = promisify(execFile);

test("normalizes Workshop URLs", () => {
  assert.equal(normalizeWorkshopUrl("https://example.com/workshop/"), "https://example.com/workshop");
  assert.throws(() => normalizeWorkshopUrl("file:///tmp/workshop"), /http/);
});

test("hashes file maps deterministically", () => {
  assert.equal(hashFiles({ "b.js": "b", "a.js": "a" }), hashFiles({ "a.js": "a", "b.js": "b" }));
  assert.notEqual(hashFiles({ "a.js": "a" }), hashFiles({ "a.js": "b" }));
});

test("reconciles one-sided changes and detects conflicts", () => {
  let base = { "client.js": "base" };
  let baseHash = hashFiles(base);
  assert.equal(reconcileFiles(base, base, baseHash).action, "none");
  assert.equal(reconcileFiles({ "client.js": "local" }, base, baseHash).action, "push");
  assert.equal(reconcileFiles(base, { "client.js": "remote" }, baseHash).action, "pull");
  assert.equal(reconcileFiles(
      { "client.js": "local" }, { "client.js": "remote" }, baseHash).action, "conflict");
});

test("rejects project paths that escape the project", () => {
  assert.throws(() => resolveProjectFile("/tmp/project", "../secret"), /Invalid/);
  assert.throws(() => resolveProjectFile("/tmp/project", "/tmp/secret"), /Invalid/);
  assert.equal(resolveProjectFile("/tmp/project", "src/client.js"), "/tmp/project/src/client.js");
});

test("validates compiled project manifests", async () => {
  let directory = await mkdtemp(join(tmpdir(), "gadget-manifest-"));
  try {
    let manifest = {
      version: 1,
      workshop: "https://workshop.example",
      build: {
        command: "pnpm build",
        watchCommand: "pnpm dev",
        outputDirectory: ".gadget/dist",
        requiredFiles: ["client.js", "server.js"],
      },
    };
    await writeFile(join(directory, "gadget.json"), JSON.stringify(manifest));
    assert.deepEqual((await readManifest(directory)).build, manifest.build);
    manifest.build.outputDirectory = "../outside";
    await writeFile(join(directory, "gadget.json"), JSON.stringify(manifest));
    await assert.rejects(readManifest(directory), /Invalid Gadget filename/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("scaffolds the React and TypeScript template", async () => {
  let parent = await mkdtemp(join(tmpdir(), "gadget-template-"));
  let directory = join(parent, "demo");
  try {
    await execFileAsync(process.execPath, [
      join(import.meta.dirname, "../src/cli.mjs"),
      "init",
      directory,
      "--template",
      "react-ts",
    ]);
    let manifest = JSON.parse(await readFile(join(directory, "gadget.json"), "utf8"));
    assert.equal(manifest.workshop, "http://localhost:3000");
    assert.equal(manifest.build.outputDirectory, ".gadget/dist");
    assert.match(await readFile(join(directory, "src/client/App.tsx"), "utf8"), /React \+ Kumo/);
    assert.match(await readFile(join(directory, "src/server/index.ts"), "utf8"), /class Gadget/);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});
