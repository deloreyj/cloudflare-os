#!/usr/bin/env node

import { randomBytes } from "node:crypto";
import { watch } from "node:fs";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { basename, resolve } from "node:path";
import { spawn } from "node:child_process";
import { WebSocketServer } from "ws";
import {
  needsSecureCallback,
  startQuickTunnel,
  websocketUrlForTunnel,
} from "./secure-tunnel.mjs";
import {
  directoryExists,
  hashFiles,
  normalizeWorkshopUrl,
  readManifest,
  readProjectFiles,
  readState,
  reconcileFiles,
  replaceProjectFiles,
  resolveProjectFile,
  writeManifest,
  writeState,
} from "./project.mjs";

const HELP = `Gadget local development

Usage:
  gadget init [directory] [--template vanilla|react-ts] [--workshop URL]
  gadget link [--no-open]
  gadget dev [--no-open]
  gadget pull [--no-open]
  gadget push [--no-open]

The browser performs Workshop authentication. The CLI accepts only the one browser connection
carrying its random pairing nonce.`;

function parseOptions(args) {
  let positional = [];
  let options = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--no-open") options.open = false;
    else if (args[i] === "--workshop") options.workshop = args[++i];
    else if (args[i] === "--template") options.template = args[++i];
    else positional.push(args[i]);
  }
  return { positional, options };
}

async function init(args) {
  let { positional, options } = parseOptions(args);
  let projectDir = resolve(positional[0] ?? ".");
  let workshop = normalizeWorkshopUrl(options.workshop ?? "http://localhost:3000");
  let template = options.template ?? "vanilla";
  if (template !== "vanilla" && template !== "react-ts") {
    throw new Error(`Unknown template: ${template}. Choose vanilla or react-ts.`);
  }
  if (await directoryExists(projectDir)) {
    if ((await readdir(projectDir)).length > 0) {
      throw new Error(`Directory is not empty: ${projectDir}`);
    }
  }
  await mkdir(projectDir, { recursive: true });
  if (template === "react-ts") {
    let templateDirectory = resolve(import.meta.dirname, "../templates/react-ts");
    await copyDirectory(templateDirectory, projectDir);
    await writeManifest(projectDir, {
      version: 1,
      workshop,
      build: {
        command: "pnpm build",
        watchCommand: "pnpm dev",
        outputDirectory: ".gadget/dist",
        requiredFiles: ["client.js", "server.js"],
      },
    });
    console.log(`Created React Gadget project in ${projectDir}`);
    console.log(`Next: cd ${projectDir} && pnpm install && gadget dev`);
    return;
  }
  await writeManifest(projectDir, { version: 1, workshop });
  await writeFile(resolve(projectDir, "client.js"),
`let greeting = await gadget.greet("World");
document.body.appendChild(document.createTextNode(greeting));
`);
  await writeFile(resolve(projectDir, "server.js"),
`import { DurableObject } from "cloudflare:workers";

export class Gadget extends DurableObject {
  greet(name) {
    console.log("Greeting", name);
    return \`Hello, \${name}!\`;
  }
}
`);
  await writeFile(resolve(projectDir, "README.md"),
`# ${basename(projectDir)}

Run \`gadget dev\` to link this directory to a Workshop Gadget and start live synchronization.
`);
  await writeFile(resolve(projectDir, ".gitignore"), ".gadget/\n");
  console.log(`Created Gadget project in ${projectDir}`);
  console.log(`Next: cd ${projectDir} && gadget dev`);
}

async function copyDirectory(source, destination) {
  await mkdir(destination, { recursive: true });
  for (let entry of await readdir(source, { withFileTypes: true })) {
    let sourcePath = resolve(source, entry.name);
    let destinationPath = resolve(destination, entry.name);
    if (entry.isDirectory()) await copyDirectory(sourcePath, destinationPath);
    else if (entry.isFile()) await writeFile(destinationPath, await readFile(sourcePath));
  }
}

function openBrowser(url) {
  let command;
  let args;
  if (process.platform === "darwin") [command, args] = ["open", [url]];
  else if (process.platform === "win32") [command, args] = ["cmd", ["/c", "start", "", url]];
  else [command, args] = ["xdg-open", [url]];
  let child = spawn(command, args, { detached: true, stdio: "ignore" });
  child.unref();
}

function formatLog(message) {
  let time = message.timestamp ? new Date(message.timestamp).toLocaleTimeString() : "";
  let source = message.source ? `[${message.source}]` : "";
  let level = message.level ? message.level.toUpperCase() : "LOG";
  let values = Array.isArray(message.message) ? message.message : [message.message];
  return `${time} ${source} ${level} ${values.map(value =>
    typeof value === "string" ? value : JSON.stringify(value)).join(" ")}`.trim();
}

function runBuildCommand(command, projectDir, { watch: shouldWatch = false } = {}) {
  let child = spawn(command, {
    cwd: projectDir,
    detached: shouldWatch && process.platform !== "win32",
    shell: true,
    stdio: "inherit",
  });
  if (shouldWatch) {
    child.buildError = undefined;
    child.once("error", error => { child.buildError = error; });
    return child;
  }
  return new Promise((resolveBuild, rejectBuild) => {
    child.once("error", rejectBuild);
    child.once("exit", (code, signal) => {
      if (code === 0) resolveBuild();
      else rejectBuild(new Error(
        `Build failed${signal ? ` with signal ${signal}` : ` with exit code ${code}`}.`));
    });
  });
}

async function waitForBuildOutput(directory, requiredFiles, child) {
  let deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.buildError) throw child.buildError;
    if (child.exitCode !== null) {
      throw new Error(`Build watcher exited with code ${child.exitCode}.`);
    }
    try {
      let files = await readProjectFiles(directory);
      if (requiredFiles.every(name => Object.hasOwn(files, name))) return;
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
    await new Promise(resolveWait => setTimeout(resolveWait, 50));
  }
  throw new Error(`Build did not produce ${requiredFiles.join(", ")} within 30 seconds.`);
}

async function runBridge(command, args) {
  let { options } = parseOptions(args);
  let projectDir = process.cwd();
  let manifest = await readManifest(projectDir);
  let syncDirectory = manifest.build
    ? resolveProjectFile(projectDir, manifest.build.outputDirectory)
    : projectDir;
  let buildProcess;
  if (manifest.build && command === "push") {
    await runBuildCommand(manifest.build.command, projectDir);
  } else if (manifest.build && command === "dev") {
    await Promise.all(manifest.build.requiredFiles.map(name =>
      rm(resolveProjectFile(syncDirectory, name), { force: true })));
    buildProcess = runBuildCommand(manifest.build.watchCommand, projectDir, { watch: true });
    await waitForBuildOutput(syncDirectory, manifest.build.requiredFiles, buildProcess);
  }
  await mkdir(syncDirectory, { recursive: true });
  let nonce = randomBytes(24).toString("base64url");
  let httpServer = createServer((_request, response) => {
    response.writeHead(404);
    response.end();
  });
  let sockets = new WebSocketServer({ noServer: true });
  let connected = false;
  let secureTunnelProcess;

  httpServer.on("upgrade", (request, socket, head) => {
    let url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (connected || url.searchParams.get("nonce") !== nonce) {
      socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
      socket.destroy();
      return;
    }
    sockets.handleUpgrade(request, socket, head, websocket => {
      connected = true;
      sockets.emit("connection", websocket, request);
    });
  });

  await new Promise((resolveListen, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(0, "127.0.0.1", resolveListen);
  });
  let address = httpServer.address();
  let port = typeof address === "object" && address ? address.port : 0;
  let callback = `ws://127.0.0.1:${port}/?nonce=${encodeURIComponent(nonce)}`;
  if (needsSecureCallback(manifest.workshop)) {
    console.log("Opening a temporary secure tunnel to the local Gadget CLI…");
    try {
      let tunnel = await startQuickTunnel(port);
      secureTunnelProcess = tunnel.process;
      callback = websocketUrlForTunnel(tunnel.url, nonce);
    } catch (error) {
      sockets.close();
      httpServer.close();
      throw new Error(
        `Could not open a secure callback for ${manifest.workshop}. ` +
        `Install cloudflared and try again. ${error.message}`,
        { cause: error });
    }
  }
  let params = new URLSearchParams({
    callback,
    mode: command,
    project: basename(projectDir),
  });
  if (manifest.workspaceId && Number.isInteger(manifest.gadgetId)) {
    params.set("workspace", manifest.workspaceId);
    params.set("gadget", String(manifest.gadgetId));
  }
  let pairingUrl = command === "dev" && manifest.workspaceId && Number.isInteger(manifest.gadgetId)
    ? `${manifest.workshop}/workspace/${encodeURIComponent(manifest.workspaceId)}?${new URLSearchParams({
        w: String(manifest.gadgetId),
        localDev: params.get("callback"),
        localDevGadget: String(manifest.gadgetId),
      })}`
    : `${manifest.workshop}/local-dev?${params}`;
  console.log(`Open this URL to connect:\n${pairingUrl}\n`);
  if (options.open !== false) openBrowser(pairingUrl);

  let watcher;
  let websocket;
  let applyingRemote = false;
  let sendTimer;
  let initialized = false;
  let finished = false;
  let appliedWaiter;
  let localPushQueue = Promise.resolve();

  const sendFilesInChunks = (files) => {
    websocket.send(JSON.stringify({ type: "replaceFilesStart" }));
    for (let [name, content] of Object.entries(files)) {
      for (let offset = 0; offset < content.length; offset += 64 * 1024) {
        websocket.send(JSON.stringify({
          type: "replaceFileChunk",
          name,
          content: content.slice(offset, offset + 64 * 1024),
        }));
      }
      if (content.length === 0) {
        websocket.send(JSON.stringify({ type: "replaceFileChunk", name, content: "" }));
      }
    }
    websocket.send(JSON.stringify({ type: "replaceFilesEnd" }));
  };

  const sendLocalFiles = () => {
    let operation = localPushQueue.then(async () => {
      if (!websocket || websocket.readyState !== websocket.OPEN) {
        throw new Error("Browser bridge is not connected.");
      }
      let files = await readProjectFiles(syncDirectory);
      let applied = new Promise((resolveApplied, rejectApplied) => {
        let timeout = setTimeout(() => {
          appliedWaiter = undefined;
          rejectApplied(new Error("Workshop did not acknowledge the file update."));
        }, 20_000);
        appliedWaiter = {
          resolve: () => {
            clearTimeout(timeout);
            appliedWaiter = undefined;
            resolveApplied();
          },
          reject: error => {
            clearTimeout(timeout);
            appliedWaiter = undefined;
            rejectApplied(error);
          },
        };
      });
      sendFilesInChunks(files);
      await applied;
      await writeState(projectDir, { hash: hashFiles(files) });
    });
    localPushQueue = operation.catch(() => {});
    return operation;
  };

  const finish = (code = 0) => {
    if (finished) return;
    finished = true;
    watcher?.close();
    if (buildProcess?.exitCode === null) {
      try {
        if (process.platform === "win32") buildProcess.kill();
        else process.kill(-buildProcess.pid, "SIGTERM");
      } catch (error) {
        if (error?.code !== "ESRCH") throw error;
      }
    }
    if (secureTunnelProcess?.exitCode === null) secureTunnelProcess.kill();
    websocket?.close();
    sockets.close();
    httpServer.close();
    process.exitCode = code;
  };

  process.once("exit", () => {
    if (secureTunnelProcess?.exitCode === null) secureTunnelProcess.kill();
  });

  buildProcess?.once("exit", code => {
    if (!finished) {
      console.error(`Build watcher exited${code === null ? "" : ` with code ${code}`}.`);
      finish(1);
    }
  });

  sockets.on("connection", ws => {
    websocket = ws;
    let messageQueue = Promise.resolve();
    let incomingFiles;
    let incomingMetadata;
    console.log("Browser paired. Waiting for Workshop…");
    ws.on("message", raw => {
      let message;
      try {
        message = JSON.parse(raw.toString());
      } catch (error) {
        console.error(error.message);
        finish(1);
        return;
      }
      if (message.type === "filesStart") {
        incomingFiles = {};
        incomingMetadata = { ...message, type: message.transferType };
        delete incomingMetadata.transferType;
        return;
      }
      if (message.type === "fileChunk" && incomingFiles &&
          typeof message.name === "string" && typeof message.content === "string") {
        incomingFiles[message.name] = (incomingFiles[message.name] ?? "") + message.content;
        return;
      }
      if (message.type === "filesEnd" && incomingFiles && incomingMetadata) {
        message = { ...incomingMetadata, files: incomingFiles };
        incomingFiles = undefined;
        incomingMetadata = undefined;
      }
      if (message.type === "filesApplied") {
        appliedWaiter?.resolve();
        return;
      }
      if (message.type === "error" && appliedWaiter) {
        appliedWaiter.reject(new Error(message.message));
        return;
      }
      messageQueue = messageQueue.then(async () => {
        if (message.type === "error") throw new Error(message.message);
        if (message.type === "log") {
          console.log(formatLog(message));
          return;
        }
        if (message.type === "remoteFiles") {
          if (!initialized || command !== "dev") return;
          let localFiles = await readProjectFiles(syncDirectory);
          let remoteFiles = message.files ?? {};
          let state = await readState(projectDir);
          let reconciliation = reconcileFiles(localFiles, remoteFiles, state.hash);
          if (reconciliation.action === "none") {
            await writeState(projectDir, { hash: reconciliation.hash });
          } else if (reconciliation.action === "pull") {
            applyingRemote = true;
            await replaceProjectFiles(syncDirectory, localFiles, remoteFiles);
            await writeState(projectDir, { hash: reconciliation.hash });
            setTimeout(() => { applyingRemote = false; }, 100);
            console.log("Applied changes from Workshop.");
          } else if (reconciliation.action === "conflict") {
            console.error("Local and Workshop files changed concurrently; synchronization stopped.");
            console.error("Run `gadget pull` or `gadget push` to choose which copy wins.");
            finish(1);
          }
          return;
        }
        if (message.type !== "ready") return;
        if (initialized) return;
        initialized = true;

        let bindingChanged = manifest.workspaceId !== message.workspaceId ||
          manifest.gadgetId !== message.gadgetId;
        manifest = {
          ...manifest,
          workspaceId: message.workspaceId,
          gadgetId: message.gadgetId,
        };
        await writeManifest(projectDir, manifest);
        let localFiles = await readProjectFiles(syncDirectory);
        let remoteFiles = message.files ?? {};

        if (command === "link") {
          if (Object.keys(localFiles).length === 0) {
            await replaceProjectFiles(syncDirectory, localFiles, remoteFiles);
            await writeState(projectDir, { hash: hashFiles(remoteFiles) });
          }
          console.log(`Linked to ${message.workspaceTitle} / ${message.gadgetTitle}`);
          finish();
          return;
        }
        if (command === "pull") {
          await replaceProjectFiles(syncDirectory, localFiles, remoteFiles);
          await writeState(projectDir, { hash: hashFiles(remoteFiles) });
          console.log(`Pulled ${Object.keys(remoteFiles).length} files from Workshop.`);
          finish();
          return;
        }
        if (command === "push") {
          await sendLocalFiles();
          console.log(`Pushed ${Object.keys(localFiles).length} files to Workshop.`);
          finish();
          return;
        }

        let state = bindingChanged ? {} : await readState(projectDir);
        let reconciliation = reconcileFiles(localFiles, remoteFiles, state.hash);
        if (reconciliation.action === "conflict") {
          console.error("Both local and Workshop files differ from the last synchronized state.");
          console.error("Run `gadget pull` or `gadget push` to choose which copy wins.");
          finish(1);
          return;
        }
        if (reconciliation.action === "pull") {
          applyingRemote = true;
          await replaceProjectFiles(syncDirectory, localFiles, remoteFiles);
          await writeState(projectDir, { hash: reconciliation.hash });
          setTimeout(() => { applyingRemote = false; }, 100);
          console.log("Pulled newer Workshop files.");
        } else if (reconciliation.action === "push") {
          await sendLocalFiles();
          console.log("Pushed newer local files.");
        } else {
          await writeState(projectDir, { hash: reconciliation.hash });
        }
        console.log(`Watching ${syncDirectory}`);
        console.log(`Preview: ${manifest.workshop}/workspace/${manifest.workspaceId}?w=${manifest.gadgetId}`);

        watcher = watch(syncDirectory, { recursive: true }, (_event, filename) => {
          if (!filename || applyingRemote) return;
          clearTimeout(sendTimer);
          sendTimer = setTimeout(() => void sendLocalFiles().catch(error => {
            console.error(`Sync failed: ${error.message}`);
          }), 75);
        });
      }).catch(error => {
        console.error(error.message);
        finish(1);
      });
    });
    ws.on("close", () => {
      if (!finished && process.exitCode === undefined) {
        console.error("Browser bridge disconnected.");
        finish(1);
      }
    });
  });
}

async function main() {
  let [command, ...args] = process.argv.slice(2);
  if (!command || command === "help" || command === "--help" || command === "-h") {
    console.log(HELP);
    return;
  }
  if (command === "init") return init(args);
  if (["link", "dev", "pull", "push"].includes(command)) return runBridge(command, args);
  throw new Error(`Unknown command: ${command}\n\n${HELP}`);
}

main().catch(error => {
  console.error(`error: ${error.message}`);
  process.exitCode = 1;
});
