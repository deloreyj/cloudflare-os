import { DurableObject } from "cloudflare:workers";
import { createTypedStorage } from "@gadgets/typed-storage";
import type { SharedCodexAuthorization, SharedCodexStatus } from "@gadgets/workshop-shared/api";
import {
  exchangeCodexDeviceAuthorization,
  pollCodexDeviceAuthorization,
  refreshCodexCredential,
  startCodexDeviceAuthorization,
  type CodexDeviceAuthorization,
  type CodexOAuthCredential,
} from "./shared-codex-oauth.js";

const REFRESH_WINDOW_MS = 5 * 60 * 1000;
const SLOW_DOWN_MS = 5_000;

type PendingAuthorization = CodexDeviceAuthorization & { nextPollAt: number };

function makeSharedCodexStorage(storage: DurableObjectStorage) {
  return createTypedStorage(storage, {
    singletons: {
      pendingAuthorization: <PendingAuthorization | null>null,
      credential: <CodexOAuthCredential | null>null,
    },
  });
}

type SharedCodexStorage = ReturnType<typeof makeSharedCodexStorage>;

function publicAuthorization(
    authorization: PendingAuthorization): SharedCodexAuthorization {
  return {
    verificationUri: authorization.verificationUri,
    userCode: authorization.userCode,
    intervalMs: authorization.intervalMs,
    expiresAt: authorization.expiresAt,
  };
}

// Deployment-wide Codex credential singleton. It is always addressed as getByName(""). Public
// clients only reach it through the admin capability; model routing will use getAccessToken()
// internally. Access and refresh tokens never cross either boundary.
export class SharedCodexCredentials extends DurableObject<Cloudflare.Env> {
  private storage: SharedCodexStorage;
  private mutationTail = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env);
    this.storage = makeSharedCodexStorage(ctx.storage);
  }

  getStatus(): SharedCodexStatus {
    let pending = this.storage.pendingAuthorization.get();
    if (pending && pending.expiresAt > Date.now()) {
      return { state: "authorizing", ...publicAuthorization(pending) };
    }

    let credential = this.storage.credential.get();
    return credential
      ? { state: "connected", expiresAt: credential.expires }
      : { state: "disconnected" };
  }

  startAuthorization(): Promise<SharedCodexStatus> {
    return this.#mutate(async () => {
      let authorization = await startCodexDeviceAuthorization();
      let pending = {
        ...authorization,
        nextPollAt: Date.now() + authorization.intervalMs,
      };
      this.storage.pendingAuthorization.put(pending);
      return { state: "authorizing", ...publicAuthorization(pending) };
    });
  }

  pollAuthorization(): Promise<SharedCodexStatus> {
    return this.#mutate(async () => {
      let pending = this.storage.pendingAuthorization.get();
      if (!pending) return this.getStatus();
      if (pending.expiresAt <= Date.now()) {
        this.storage.pendingAuthorization.put(null);
        return this.getStatus();
      }
      if (pending.nextPollAt > Date.now()) {
        return { state: "authorizing", ...publicAuthorization(pending) };
      }

      pending.nextPollAt = Date.now() + pending.intervalMs;
      this.storage.pendingAuthorization.put(pending);
      let result = await pollCodexDeviceAuthorization(pending);
      if (result.status === "slow_down") {
        pending.intervalMs += SLOW_DOWN_MS;
        pending.nextPollAt = Date.now() + pending.intervalMs;
        this.storage.pendingAuthorization.put(pending);
      } else if (result.status === "complete") {
        let credential = await exchangeCodexDeviceAuthorization(result);
        this.storage.credential.put(credential);
        this.storage.pendingAuthorization.put(null);
        return { state: "connected", expiresAt: credential.expires };
      }
      return { state: "authorizing", ...publicAuthorization(pending) };
    });
  }

  disconnect(): Promise<void> {
    return this.#mutate(async () => {
      this.storage.pendingAuthorization.put(null);
      this.storage.credential.put(null);
    });
  }

  // Internal model-routing API. Refreshes early so a token cannot expire during a long agent turn;
  // all callers serialize through #mutate, which preserves rotating refresh tokens under load.
  getAccessToken(): Promise<string | null> {
    return this.#mutate(async () => {
      let credential = this.storage.credential.get();
      if (!credential) return null;
      if (credential.expires > Date.now() + REFRESH_WINDOW_MS) return credential.access;

      let refreshed = await refreshCodexCredential(credential.refresh);
      this.storage.credential.put(refreshed);
      return refreshed.access;
    });
  }

  async #mutate<T>(operation: () => Promise<T>): Promise<T> {
    let previous = this.mutationTail;
    let release!: () => void;
    this.mutationTail = new Promise<void>(resolve => { release = resolve; });
    await previous;
    try {
      return await operation();
    } finally {
      release();
    }
  }
}
