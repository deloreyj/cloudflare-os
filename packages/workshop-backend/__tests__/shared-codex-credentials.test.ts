import { afterEach, describe, expect, it, vi } from "vitest";
import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import type { SharedCodexCredentials } from "../src/shared-codex-credentials.js";
import type { CodexOAuthCredential } from "../src/shared-codex-oauth.js";

declare module "cloudflare:workers" {
  interface ProvidedEnv {
    TEST_SHARED_CODEX: DurableObjectNamespace<SharedCodexCredentials>;
  }
}

const ACCOUNT_CLAIM = "https://api.openai.com/auth";

function encodeJwtPart(value: object): string {
  return btoa(JSON.stringify(value))
      .replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function jwt(accountId: string, subject = "user"): string {
  return `${encodeJwtPart({ alg: "none" })}.${encodeJwtPart({
    sub: subject,
    [ACCOUNT_CLAIM]: { chatgpt_account_id: accountId },
  })}.signature`;
}

function credentialResponse(
    access: string, refresh: string, expiresIn = 3600): Response {
  return Response.json({ access_token: access, refresh_token: refresh, expires_in: expiresIn });
}

function startResponse(interval = 0): Response {
  return Response.json({
    device_auth_id: "device-auth-id",
    user_code: "ABCD-EFGH",
    interval,
  });
}

function approvedResponse(): Response {
  return Response.json({
    authorization_code: "authorization-code",
    code_verifier: "code-verifier",
  });
}

function stub() {
  return env.TEST_SHARED_CODEX.getByName(crypto.randomUUID());
}

describe("shared Codex credentials", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("connects, reports only public state, and disconnects", async () => {
    let access = jwt("account-123");
    let responses = [
      () => startResponse(),
      () => approvedResponse(),
      () => credentialResponse(access, "refresh-secret"),
    ];
    vi.stubGlobal("fetch", vi.fn(async () => responses.shift()!()));

    await runInDurableObject(stub(), async (instance: SharedCodexCredentials) => {
      expect(instance.getStatus()).toEqual({ state: "disconnected" });
      await expect(instance.startAuthorization()).resolves.toMatchObject({
        state: "authorizing",
        verificationUri: "https://auth.openai.com/codex/device",
        userCode: "ABCD-EFGH",
        intervalMs: 0,
      });
      expect(instance.getStatus()).not.toHaveProperty("deviceAuthId");

      await expect(instance.pollAuthorization()).resolves.toMatchObject({
        state: "connected",
        expiresAt: expect.any(Number),
      });
      await expect(instance.getAccessToken()).resolves.toBe(access);

      await instance.disconnect();
      expect(instance.getStatus()).toEqual({ state: "disconnected" });
      await expect(instance.getAccessToken()).resolves.toBeNull();
    });
  });

  it("backs off when device authorization asks it to slow down", async () => {
    let fetchMock = vi.fn(async () => fetchMock.mock.calls.length === 1
      ? startResponse()
      : Response.json({ error: { code: "slow_down" } }, { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);

    await runInDurableObject(stub(), async (instance: SharedCodexCredentials) => {
      await instance.startAuthorization();
      await expect(instance.pollAuthorization()).resolves.toMatchObject({
        state: "authorizing",
        intervalMs: 5000,
      });
      await instance.pollAuthorization();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  it("serializes refreshes and persists the rotated credential", async () => {
    let firstAccess = jwt("account-123", "before-refresh");
    let refreshedAccess = jwt("account-123", "after-refresh");
    let responses = [
      () => startResponse(),
      () => approvedResponse(),
      () => credentialResponse(firstAccess, "old-refresh", 1),
      () => credentialResponse(refreshedAccess, "rotated-refresh"),
    ];
    let fetchMock = vi.fn(async () => responses.shift()!());
    vi.stubGlobal("fetch", fetchMock);

    await runInDurableObject(stub(), async (instance: SharedCodexCredentials, state) => {
      await instance.startAuthorization();
      await instance.pollAuthorization();

      await expect(Promise.all([
        instance.getAccessToken(),
        instance.getAccessToken(),
      ])).resolves.toEqual([refreshedAccess, refreshedAccess]);

      expect(fetchMock).toHaveBeenCalledTimes(4);
      expect(fetchMock.mock.calls[3][1]?.body?.toString()).toContain(
          "refresh_token=old-refresh");
      expect(state.storage.kv.get<CodexOAuthCredential>("credential")?.refresh)
          .toBe("rotated-refresh");
    });
  });
});
