import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";

export const MANIFEST_NAME = "gadget.json";
export const STATE_DIRECTORY = ".gadget";
export const STATE_NAME = "state.json";

const IGNORED_NAMES = new Set([
  MANIFEST_NAME,
  STATE_DIRECTORY,
  ".git",
  ".gitignore",
  "node_modules",
]);

export function normalizeWorkshopUrl(value) {
  let url = new URL(value);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Workshop URL must use http:// or https://.");
  }
  url.hash = "";
  url.search = "";
  url.pathname = url.pathname.replace(/\/+$/, "");
  return url.toString().replace(/\/$/, "");
}

export async function readManifest(projectDir) {
  let path = join(projectDir, MANIFEST_NAME);
  let parsed;
  try {
    parsed = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") {
      throw new Error(`No ${MANIFEST_NAME} found. Run "gadget init" first.`, { cause: error });
    }
    throw new Error(`Could not read ${MANIFEST_NAME}: ${error.message}`, { cause: error });
  }
  if (parsed.version !== 1 || typeof parsed.workshop !== "string") {
    throw new Error(`${MANIFEST_NAME} is not a supported Gadget project manifest.`);
  }
  if (parsed.build !== undefined &&
      (typeof parsed.build !== "object" || typeof parsed.build.command !== "string" ||
       typeof parsed.build.watchCommand !== "string" ||
       typeof parsed.build.outputDirectory !== "string" ||
       !Array.isArray(parsed.build.requiredFiles) ||
       parsed.build.requiredFiles.some(name => typeof name !== "string"))) {
    throw new Error(`${MANIFEST_NAME} has an invalid build configuration.`);
  }
  parsed.workshop = normalizeWorkshopUrl(parsed.workshop);
  if (parsed.build) resolveProjectFile(projectDir, parsed.build.outputDirectory);
  return parsed;
}

export async function writeManifest(projectDir, manifest) {
  await writeFile(join(projectDir, MANIFEST_NAME), `${JSON.stringify(manifest, null, 2)}\n`);
}

async function walk(directory, root, files) {
  for (let entry of await readdir(directory, { withFileTypes: true })) {
    if (IGNORED_NAMES.has(entry.name)) continue;
    let absolute = join(directory, entry.name);
    if (entry.isDirectory()) {
      await walk(absolute, root, files);
    } else if (entry.isFile()) {
      let name = relative(root, absolute).split(sep).join("/");
      files[name] = await readFile(absolute, "utf8");
    }
  }
}

export async function readProjectFiles(projectDir) {
  let files = {};
  await walk(projectDir, projectDir, files);
  return files;
}

export async function replaceProjectFiles(projectDir, previousFiles, nextFiles) {
  for (let name of Object.keys(previousFiles)) {
    if (!(name in nextFiles)) {
      await rm(resolveProjectFile(projectDir, name), { force: true });
    }
  }
  for (let [name, content] of Object.entries(nextFiles)) {
    let path = resolveProjectFile(projectDir, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  }
}

export function resolveProjectFile(projectDir, name) {
  if (!name || name.startsWith("/") || name.includes("\\")) {
    throw new Error(`Invalid Gadget filename: ${name}`);
  }
  let root = resolve(projectDir);
  let path = resolve(root, name);
  if (path === root || !path.startsWith(`${root}${sep}`)) {
    throw new Error(`Invalid Gadget filename: ${name}`);
  }
  return path;
}

export function hashFiles(files) {
  let hash = createHash("sha256");
  for (let name of Object.keys(files).toSorted()) {
    hash.update(name);
    hash.update("\0");
    hash.update(files[name]);
    hash.update("\0");
  }
  return hash.digest("hex");
}

export function reconcileFiles(localFiles, remoteFiles, baseHash) {
  let localHash = hashFiles(localFiles);
  let remoteHash = hashFiles(remoteFiles);
  if (localHash === remoteHash) return { action: "none", hash: localHash };
  if (!baseHash) {
    if (Object.keys(remoteFiles).length === 0) return { action: "push", hash: localHash };
    if (Object.keys(localFiles).length === 0) return { action: "pull", hash: remoteHash };
    return { action: "conflict", localHash, remoteHash };
  }
  let localChanged = localHash !== baseHash;
  let remoteChanged = remoteHash !== baseHash;
  if (localChanged && remoteChanged) return { action: "conflict", localHash, remoteHash };
  if (localChanged) return { action: "push", hash: localHash };
  if (remoteChanged) return { action: "pull", hash: remoteHash };
  return { action: "conflict", localHash, remoteHash };
}

export async function readState(projectDir) {
  try {
    return JSON.parse(await readFile(join(projectDir, STATE_DIRECTORY, STATE_NAME), "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return {};
    throw error;
  }
}

export async function writeState(projectDir, state) {
  let directory = join(projectDir, STATE_DIRECTORY);
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, STATE_NAME), `${JSON.stringify(state, null, 2)}\n`);
}

export async function directoryExists(path) {
  try {
    return (await stat(path)).isDirectory();
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}
