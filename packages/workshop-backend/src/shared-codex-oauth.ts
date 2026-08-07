// Worker-safe OpenAI Codex device authorization and token refresh primitives.
//
// @earendil-works/pi-ai implements this flow for command-line clients, but its OAuth module starts
// a Node HTTP callback server and is intentionally not usable in Workers. Keep this adapter narrow
// and return pi-ai's canonical OAuth credential shape so the model layer needs no translation.

import type { OAuthCredentials } from "@earendil-works/pi-ai/oauth";
import { decodeJwt } from "jose";

const CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
const AUTH_BASE_URL = "https://auth.openai.com";
const DEVICE_USER_CODE_URL = `${AUTH_BASE_URL}/api/accounts/deviceauth/usercode`;
const DEVICE_TOKEN_URL = `${AUTH_BASE_URL}/api/accounts/deviceauth/token`;
const DEVICE_VERIFICATION_URI = `${AUTH_BASE_URL}/codex/device`;
const DEVICE_REDIRECT_URI = `${AUTH_BASE_URL}/deviceauth/callback`;
const TOKEN_URL = `${AUTH_BASE_URL}/oauth/token`;
const DEVICE_CODE_LIFETIME_MS = 15 * 60 * 1000;
const ACCOUNT_CLAIM = "https://api.openai.com/auth";

export type CodexDeviceAuthorization = {
  deviceAuthId: string;
  userCode: string;
  verificationUri: string;
  intervalMs: number;
  expiresAt: number;
};

export type CodexDevicePollResult =
  | { status: "pending" }
  | { status: "slow_down" }
  | { status: "complete"; authorizationCode: string; codeVerifier: string };

export type CodexOAuthCredential = OAuthCredentials & { accountId: string };

export class CodexOAuthError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "CodexOAuthError";
  }
}

type DeviceAuthorizationResponse = {
  device_auth_id?: unknown;
  user_code?: unknown;
  interval?: unknown;
};

type DeviceTokenResponse = {
  authorization_code?: unknown;
  code_verifier?: unknown;
  error?: unknown;
};

type TokenResponse = {
  access_token?: unknown;
  refresh_token?: unknown;
  expires_in?: unknown;
  error?: unknown;
};

export async function startCodexDeviceAuthorization(
    signal?: AbortSignal): Promise<CodexDeviceAuthorization> {
  const response = await fetch(DEVICE_USER_CODE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: CLIENT_ID }),
    signal,
  });
  if (!response.ok) {
    response.body?.cancel();
    throw new CodexOAuthError(
        response.status,
        `OpenAI Codex device authorization failed with status ${response.status}.`);
  }

  const result = await response.json().catch(() => null) as DeviceAuthorizationResponse | null;
  const intervalSeconds = typeof result?.interval === "string"
    ? Number(result.interval.trim())
    : result?.interval;
  if (typeof result?.device_auth_id !== "string" || result.device_auth_id.length === 0 ||
      typeof result.user_code !== "string" || result.user_code.length === 0 ||
      typeof intervalSeconds !== "number" || !Number.isFinite(intervalSeconds) ||
      intervalSeconds < 0) {
    throw new CodexOAuthError(
        response.status, "OpenAI Codex device authorization returned an invalid response.");
  }

  return {
    deviceAuthId: result.device_auth_id,
    userCode: result.user_code,
    verificationUri: DEVICE_VERIFICATION_URI,
    intervalMs: intervalSeconds * 1000,
    expiresAt: Date.now() + DEVICE_CODE_LIFETIME_MS,
  };
}

export async function pollCodexDeviceAuthorization(
    authorization: CodexDeviceAuthorization,
    signal?: AbortSignal,
): Promise<CodexDevicePollResult> {
  const response = await fetch(DEVICE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      device_auth_id: authorization.deviceAuthId,
      user_code: authorization.userCode,
    }),
    signal,
  });
  if (response.status === 403 || response.status === 404) {
    response.body?.cancel();
    return { status: "pending" };
  }

  const result = await response.json().catch(() => null) as DeviceTokenResponse | null;
  if (!response.ok) {
    const error = typeof result?.error === "string"
      ? result.error
      : typeof (result?.error as { code?: unknown } | undefined)?.code === "string"
        ? (result!.error as { code: string }).code
        : undefined;
    if (error === "slow_down") return { status: "slow_down" };
    throw new CodexOAuthError(
        response.status,
        `OpenAI Codex device authorization poll failed with status ${response.status}` +
        `${error ? ` (${error})` : ""}.`);
  }

  if (typeof result?.authorization_code !== "string" ||
      result.authorization_code.length === 0 ||
      typeof result.code_verifier !== "string" || result.code_verifier.length === 0) {
    throw new CodexOAuthError(
        response.status, "OpenAI Codex device authorization poll returned an invalid response.");
  }

  return {
    status: "complete",
    authorizationCode: result.authorization_code,
    codeVerifier: result.code_verifier,
  };
}

export function exchangeCodexDeviceAuthorization(
    grant: { authorizationCode: string; codeVerifier: string },
    signal?: AbortSignal,
): Promise<CodexOAuthCredential> {
  return requestCredential(new URLSearchParams({
    grant_type: "authorization_code",
    client_id: CLIENT_ID,
    code: grant.authorizationCode,
    code_verifier: grant.codeVerifier,
    redirect_uri: DEVICE_REDIRECT_URI,
  }), "token exchange", signal);
}

export function refreshCodexCredential(
    refreshToken: string,
    signal?: AbortSignal,
): Promise<CodexOAuthCredential> {
  return requestCredential(new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: CLIENT_ID,
  }), "token refresh", signal);
}

async function requestCredential(
    form: URLSearchParams,
    operation: string,
    signal?: AbortSignal,
): Promise<CodexOAuthCredential> {
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form,
    signal,
  });
  const result = await response.json().catch(() => null) as TokenResponse | null;
  if (!response.ok) {
    const error = typeof result?.error === "string" ? ` (${result.error})` : "";
    throw new CodexOAuthError(
        response.status,
        `OpenAI Codex ${operation} failed with status ${response.status}${error}.`);
  }

  if (typeof result?.access_token !== "string" || result.access_token.length === 0 ||
      typeof result.refresh_token !== "string" || result.refresh_token.length === 0 ||
      typeof result.expires_in !== "number" || !Number.isFinite(result.expires_in) ||
      result.expires_in <= 0) {
    throw new CodexOAuthError(
        response.status, `OpenAI Codex ${operation} returned an invalid response.`);
  }

  let accountId: unknown;
  try {
    accountId = (decodeJwt(result.access_token)[ACCOUNT_CLAIM] as
      { chatgpt_account_id?: unknown } | undefined)?.chatgpt_account_id;
  } catch {
    // Handled by the common validation below.
  }
  if (typeof accountId !== "string" || accountId.length === 0) {
    throw new CodexOAuthError(
        response.status, `OpenAI Codex ${operation} returned an invalid access token.`);
  }

  return {
    access: result.access_token,
    refresh: result.refresh_token,
    expires: Date.now() + result.expires_in * 1000,
    accountId,
  };
}
