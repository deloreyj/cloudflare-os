import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import {
  needsSecureCallback,
  startQuickTunnel,
  websocketUrlForTunnel,
} from "../src/secure-tunnel.mjs";

test("uses secure callbacks for HTTPS workshops", () => {
  assert.equal(needsSecureCallback("https://os.example"), true);
  assert.equal(needsSecureCallback("http://localhost:3000"), false);
});

test("converts a Quick Tunnel URL into a nonce-protected WebSocket URL", () => {
  assert.equal(
    websocketUrlForTunnel("https://bright-example.trycloudflare.com", "a b"),
    "wss://bright-example.trycloudflare.com/?nonce=a+b",
  );
  assert.throws(() => websocketUrlForTunnel("https://example.com", "nonce"), /unexpected/);
});

test("waits for the Quick Tunnel connection before resolving", async () => {
  let stdout = new EventEmitter();
  let stderr = new EventEmitter();
  let child = Object.assign(new EventEmitter(), {
    stdout,
    stderr,
    exitCode: null,
    kill() {},
  });
  let invocation;
  let result = startQuickTunnel(8787, {
    spawnProcess(command, args, options) {
      invocation = { command, args, options };
      return child;
    },
    timeoutMs: 1_000,
  });
  stderr.emit("data", "Visit https://bright-example.trycloudflare.com\n");
  stderr.emit("data", "Registered tunnel connection\n");

  assert.deepEqual(await result, {
    process: child,
    url: "https://bright-example.trycloudflare.com",
  });
  assert.equal(invocation.command, "cloudflared");
  assert.deepEqual(invocation.args, [
    "tunnel", "--url", "http://127.0.0.1:8787", "--no-autoupdate",
  ]);
  assert.deepEqual(invocation.options, { stdio: ["ignore", "pipe", "pipe"] });
});
