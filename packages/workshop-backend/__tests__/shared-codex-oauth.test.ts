import { afterEach, describe, expect, it, vi } from "vitest";
import {
  exchangeCodexDeviceAuthorization,
  pollCodexDeviceAuthorization,
  refreshCodexCredential,
  startCodexDeviceAuthorization,
  type CodexDeviceAuthorization,
} from "../src/shared-codex-oauth.js";

const ACCOUNT_CLAIM = "https://api.openai.com/auth";

function encodeJwtPart(value: object): string {
  return btoa(JSON.stringify(value))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replaceAll("=", "");
}

function jwt(payload: object): string {
  return `${encodeJwtPart({ alg: "none" })}.${encodeJwtPart(payload)}.signature`;
}

function credentialResponse(overrides: Record<string, unknown> = {}): Response {
  return Response.json({
    access_token: jwt({ [ACCOUNT_CLAIM]: { chatgpt_account_id: "account-123" } }),
    refresh_token: "refresh-secret",
    expires_in: 3600,
    ...overrides,
  });
}

function deviceAuthorization(): CodexDeviceAuthorization {
  return {
    deviceAuthId: "device-auth-id",
    userCode: "ABCD-EFGH",
    verificationUri: "https://auth.openai.com/codex/device",
    intervalMs: 5000,
    expiresAt: Date.now() + 900_000,
  };
}

describe("shared Codex OAuth", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("starts a device authorization", async () => {
    const fetchMock = vi.fn(async () => Response.json({
      device_auth_id: "device-auth-id",
      user_code: "ABCD-EFGH",
      interval: "5",
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(startCodexDeviceAuthorization()).resolves.toMatchObject({
      deviceAuthId: "device-auth-id",
      userCode: "ABCD-EFGH",
      verificationUri: "https://auth.openai.com/codex/device",
      intervalMs: 5000,
      expiresAt: expect.any(Number),
    });
    expect(fetchMock).toHaveBeenCalledWith(
        "https://auth.openai.com/api/accounts/deviceauth/usercode",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ client_id: "app_EMoamEEZ73f0CkXaXp7hrann" }),
          signal: undefined,
        });
  });

  it("handles each device authorization poll state", async () => {
    const responses = [
      new Response(null, { status: 403 }),
      Response.json({ error: { code: "slow_down" } }, { status: 429 }),
      Response.json({
        authorization_code: "authorization-code",
        code_verifier: "code-verifier",
      }),
    ];
    vi.stubGlobal("fetch", vi.fn(async () => responses.shift()!));

    await expect(pollCodexDeviceAuthorization(deviceAuthorization()))
        .resolves.toEqual({ status: "pending" });
    await expect(pollCodexDeviceAuthorization(deviceAuthorization()))
        .resolves.toEqual({ status: "slow_down" });
    await expect(pollCodexDeviceAuthorization(deviceAuthorization())).resolves.toEqual({
      status: "complete",
      authorizationCode: "authorization-code",
      codeVerifier: "code-verifier",
    });
  });

  it("exchanges an approved device authorization", async () => {
    const fetchMock = vi.fn(async () => credentialResponse());
    vi.stubGlobal("fetch", fetchMock);

    await expect(exchangeCodexDeviceAuthorization({
      authorizationCode: "authorization-code",
      codeVerifier: "code-verifier",
    })).resolves.toMatchObject({
      access: expect.any(String),
      refresh: "refresh-secret",
      expires: expect.any(Number),
      accountId: "account-123",
    });
    const [, request] = fetchMock.mock.calls[0];
    expect(request?.body?.toString()).toBe(
        "grant_type=authorization_code&client_id=app_EMoamEEZ73f0CkXaXp7hrann" +
        "&code=authorization-code&code_verifier=code-verifier" +
        "&redirect_uri=https%3A%2F%2Fauth.openai.com%2Fdeviceauth%2Fcallback");
  });

  it("retains a rotated refresh token", async () => {
    const fetchMock = vi.fn(async () => credentialResponse({
      refresh_token: "rotated-refresh-secret",
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(refreshCodexCredential("old-refresh-secret")).resolves.toMatchObject({
      refresh: "rotated-refresh-secret",
      accountId: "account-123",
    });
    const [, request] = fetchMock.mock.calls[0];
    expect(request?.body?.toString()).toBe(
        "grant_type=refresh_token&refresh_token=old-refresh-secret" +
        "&client_id=app_EMoamEEZ73f0CkXaXp7hrann");
  });

  it("rejects access tokens without a ChatGPT account claim", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => credentialResponse({
      access_token: jwt({ sub: "user-123" }),
    })));

    await expect(refreshCodexCredential("refresh-secret")).rejects.toThrow(
        "OpenAI Codex token refresh returned an invalid access token.");
  });
});
