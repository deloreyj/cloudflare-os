import { spawn } from "node:child_process";

const QUICK_TUNNEL_URL = /https:\/\/([a-z0-9-]+\.trycloudflare\.com)/i;

export function needsSecureCallback(workshop) {
  return new URL(workshop).protocol === "https:";
}

export function websocketUrlForTunnel(tunnelUrl, nonce) {
  let url = new URL(tunnelUrl);
  if (url.protocol !== "https:" || !url.hostname.endsWith(".trycloudflare.com")) {
    throw new Error("Cloudflare Tunnel returned an unexpected URL.");
  }
  url.protocol = "wss:";
  url.pathname = "/";
  url.search = new URLSearchParams({ nonce }).toString();
  url.hash = "";
  return url.toString();
}

export function startQuickTunnel(port, {
  spawnProcess = spawn,
  timeoutMs = 30_000,
} = {}) {
  return new Promise((resolve, reject) => {
    let child = spawnProcess("cloudflared", [
      "tunnel",
      "--url",
      `http://127.0.0.1:${port}`,
      "--no-autoupdate",
    ], { stdio: ["ignore", "pipe", "pipe"] });
    let tunnelUrl;
    let settled = false;
    let output = "";
    let timer = setTimeout(() => fail(new Error(
      "Cloudflare Tunnel did not become ready within 30 seconds.")), timeoutMs);

    const cleanupListeners = () => {
      clearTimeout(timer);
      child.stdout?.off("data", onData);
      child.stderr?.off("data", onData);
      child.off("error", fail);
      child.off("exit", onExit);
    };
    const succeed = () => {
      if (settled || !tunnelUrl) return;
      settled = true;
      cleanupListeners();
      resolve({ process: child, url: tunnelUrl });
    };
    function fail(error) {
      if (settled) return;
      settled = true;
      cleanupListeners();
      if (child.exitCode === null) child.kill();
      reject(error);
    }
    const onExit = code => fail(new Error(
      `Cloudflare Tunnel exited before it was ready${code === null ? "." : ` (code ${code}).`}`));
    const onData = chunk => {
      output = `${output}${chunk}`.slice(-16_384);
      tunnelUrl ??= output.match(QUICK_TUNNEL_URL)?.[0];
      if (tunnelUrl && /Registered tunnel connection/i.test(output)) succeed();
    };

    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.once("error", fail);
    child.once("exit", onExit);
  });
}
