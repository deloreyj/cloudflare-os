const IDENTITY_KEYS = new Set([
  "accountid",
  "crmid",
  "customerid",
  "customerno",
  "customernumber",
  "email",
  "login",
  "mailinguserid",
  "subscriberkey",
  "userid",
]);

const MAX_DEPTH = 7;
const MAX_ENCODED_OBJECT_LENGTH = 50_000;

function normalizedKey(key: string): string {
  return key.replace(/[^a-z0-9]/gi, "").toLowerCase();
}

/** Finds a stable account identifier without exposing it outside the account object. */
export function findAccountIdentity(value: unknown, depth = 0): string | undefined {
  if (depth > MAX_DEPTH || value === null || value === undefined) return undefined;

  if (typeof value === "string") {
    let encoded = value.trim();
    if (
      encoded.length === 0
      || encoded.length > MAX_ENCODED_OBJECT_LENGTH
      || (!encoded.startsWith("{") && !encoded.startsWith("["))
    ) return undefined;
    try {
      return findAccountIdentity(JSON.parse(encoded), depth + 1);
    } catch {
      return undefined;
    }
  }

  if (typeof value !== "object") return undefined;
  let record = value as Record<string, unknown>;
  for (let [key, candidate] of Object.entries(record)) {
    let identityKey = normalizedKey(key);
    if (!IDENTITY_KEYS.has(identityKey) || typeof candidate !== "string") continue;
    let identity = candidate.trim();
    if (identity) return `${identityKey}:${identity.toLowerCase()}`;
  }
  for (let child of Object.values(record)) {
    let identity = findAccountIdentity(child, depth + 1);
    if (identity) return identity;
  }
  return undefined;
}
