import { DurableObject } from "cloudflare:workers";
import { createLogger } from "@gadgets/backend-utils/logger";
import { parse } from "node-html-parser";
import type {
  ContinenteCartIssue,
  ContinenteCartItemInput,
  ContinenteCartLine,
  ContinenteCartSnapshot,
  ContinenteStoreSelection,
  ProductPrice,
} from "./types.js";
import { findAccountIdentity } from "./account-identity.js";

const BASE_URL = "https://www.continente.pt";
const CONTROLLER_BASE =
  `${BASE_URL}/on/demandware.store/Sites-continente-Site/default/`;
const LOGIN_URL = `${CONTROLLER_BASE}Account-Login`;
const CART_URL = `${BASE_URL}/checkout/carrinho/`;
const REQUEST_TIMEOUT_MS = 20_000;
const LOGIN_FLOW_TTL_MS = 10 * 60_000;

type ContinenteAccountLogFields = {
  vendorId: string;
  event: string;
  status: number;
};

const logger = createLogger<ContinenteAccountLogFields>({
  component: "gatekeeper.continente.account",
  vendorId: "continente",
});

type StoredSession = {
  cookies: Record<string, string>;
  accountFingerprint: string;
  connectedAt: number;
  store?: ContinenteStoreSelection;
};

type PendingLogin = {
  nonce: string;
  expiresAt: number;
};

type RawPrice = {
  value?: number;
  formatted?: string;
  sales?: { value?: number; formatted?: string };
};

type RawCartItem = {
  id?: string;
  productId?: string;
  quantity?: number;
  productName?: string;
  name?: string;
  price?: RawPrice;
  unitPrice?: RawPrice;
  priceTotal?: RawPrice;
  totalPrice?: RawPrice;
};

type RawBasket = {
  items?: RawCartItem[];
  itemsSortedByBrand?: Array<{ items?: RawCartItem[] }> | RawCartItem[];
  totals?: {
    subTotal?: string;
    productsTotalPriceOnly?: number;
    totalProductsValueNumber?: number;
  };
};

type RawMiniCart = {
  basket?: RawBasket;
  cart?: RawBasket;
  error?: boolean;
  isProductInStock?: boolean;
};

/** Connection state exposed to the account management frame. */
export type ContinenteConnectionStatus = {
  connected: boolean;
  connectedAt?: number;
};

/** Result of applying a real batch addition to the upstream cart. */
export type AppliedCartBatch = {
  cart: ContinenteCartSnapshot;
  issues: ContinenteCartIssue[];
};

function formatEuros(amount: number): string {
  return new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" }).format(amount);
}

function parseEuroAmount(value: string | undefined): number {
  if (!value) return 0;
  let normalized = value.replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}(?:\D|$))/g, "")
    .replace(",", ".");
  let amount = Number(normalized);
  return Number.isFinite(amount) ? amount : 0;
}

function price(amount: number, formatted?: string): ProductPrice {
  return { amount, currency: "EUR", formatted: formatted || formatEuros(amount) };
}

function rawPrice(value: RawPrice | undefined): ProductPrice {
  let amount = value?.value ?? value?.sales?.value ?? parseEuroAmount(value?.formatted ?? value?.sales?.formatted);
  return price(amount, value?.formatted ?? value?.sales?.formatted);
}

function flattenCartItems(basket: RawBasket): RawCartItem[] {
  if (Array.isArray(basket.items)) return basket.items;
  let grouped = basket.itemsSortedByBrand;
  if (!Array.isArray(grouped)) return [];
  return grouped.flatMap((entry) => {
    let nested = (entry as { items?: RawCartItem[] }).items;
    return Array.isArray(nested) ? nested : [entry as RawCartItem];
  });
}

function snapshotFromBasket(
  basket: RawBasket | undefined,
  store: ContinenteStoreSelection | undefined,
): ContinenteCartSnapshot {
  let items: ContinenteCartLine[] = flattenCartItems(basket ?? {}).flatMap((item) => {
    let productId = item.productId ?? item.id;
    let name = item.productName ?? item.name;
    let quantity = item.quantity;
    if (!productId || !name || typeof quantity !== "number") return [];
    let unitPrice = rawPrice(item.unitPrice ?? item.price);
    let lineTotal = item.priceTotal || item.totalPrice
      ? rawPrice(item.priceTotal ?? item.totalPrice)
      : price(unitPrice.amount * quantity);
    return [{ productId, name, quantity, unitPrice, lineTotal }];
  });
  let subtotalAmount = basket?.totals?.productsTotalPriceOnly
    ?? basket?.totals?.totalProductsValueNumber
    ?? parseEuroAmount(basket?.totals?.subTotal);
  return {
    items,
    subtotal: price(subtotalAmount, basket?.totals?.subTotal),
    ...(store ? { store } : {}),
    checkoutUrl: CART_URL,
  };
}

async function fingerprint(value: string): Promise<string> {
  let digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Stores one user's authenticated Continente storefront session. */
export class ContinenteUserAccount extends DurableObject<Cloudflare.Env> {
  /** Reports whether this account currently has a storefront session. */
  getStatus(): ContinenteConnectionStatus {
    let session = this.ctx.storage.kv.get<StoredSession>("session");
    return session ? { connected: true, connectedAt: session.connectedAt } : { connected: false };
  }

  /** Starts a short-lived, one-time login handoff. */
  beginLogin(): string {
    let nonce = crypto.randomUUID();
    this.ctx.storage.kv.put<PendingLogin>("pendingLogin", {
      nonce,
      expiresAt: Date.now() + LOGIN_FLOW_TTL_MS,
    });
    return nonce;
  }

  /** Checks whether a login relay URL still names the active one-time handoff. */
  hasPendingLogin(nonce: string): boolean {
    let pending = this.ctx.storage.kv.get<PendingLogin>("pendingLogin");
    return pending?.nonce === nonce && pending.expiresAt > Date.now();
  }

  /** Consumes a one-time handoff and exchanges its official Continente PKCE result. */
  async acceptLogin(
    nonce: string,
    authorizationCode: string,
    codeVerifier: string,
  ): Promise<void> {
    if (!this.hasPendingLogin(nonce)) throw new Error("This Continente login has expired.");
    this.ctx.storage.kv.delete("pendingLogin");
    await this.completeLogin(authorizationCode, codeVerifier);
  }

  /** Exchanges the PKCE result posted by Continente's official login frame. */
  async completeLogin(authorizationCode: string, codeVerifier: string): Promise<void> {
    if (!authorizationCode || authorizationCode.length > 4_096) {
      throw new TypeError("Invalid Continente authorization code.");
    }
    if (!codeVerifier || codeVerifier.length > 1_024) {
      throw new TypeError("Invalid Continente code verifier.");
    }

    let cookies: Record<string, string> = {};
    await this.#request(cookies, new URL("/", BASE_URL), { headers: { Accept: "text/html" } });
    let response = await this.#request(cookies, new URL(LOGIN_URL), {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        Origin: BASE_URL,
        Referer: `${BASE_URL}/login/`,
      },
      body: new URLSearchParams({ authorizationCode, codeVerifier, ssoLogin: "false" }),
    });
    let payload = await response.json<unknown>();
    let identity = findAccountIdentity(payload);
    let home = await this.#request(cookies, new URL("/", BASE_URL), {
      headers: { Accept: "text/html" },
    });
    let html = await home.text();
    if (!/IS_CUSTOMER_AUTHENTICATED\s*=\s*true/.test(html)) {
      throw new Error("Continente did not establish an authenticated session.");
    }
    if (!identity) {
      let dataLayer = parse(html).querySelector("[data-page-data-layer]")
        ?.getAttribute("data-page-data-layer");
      if (dataLayer) {
        try {
          identity = findAccountIdentity(JSON.parse(dataLayer));
        } catch {
          // Ignore malformed analytics data; login fails closed below without a stable identity.
        }
      }
    }
    if (!identity) throw new Error("Continente did not return a stable account identity.");
    this.ctx.storage.kv.put<StoredSession>("session", {
      cookies,
      accountFingerprint: await fingerprint(identity),
      connectedAt: Date.now(),
    });
  }

  /** Drops all stored Continente session state. */
  async disconnect(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }

  /** Returns the stable upstream account fingerprint used for collaborator checks. */
  getAccountFingerprint(): string | null {
    return this.ctx.storage.kv.get<StoredSession>("session")?.accountFingerprint ?? null;
  }

  /** Reads the authenticated cart from Continente. */
  async getCartSnapshot(): Promise<ContinenteCartSnapshot> {
    let session = this.#session();
    let payload = await this.#miniCart(session);
    return snapshotFromBasket(payload.basket ?? payload.cart, session.store);
  }

  /** Applies a previously approved batch to the authenticated Continente cart. */
  async addCartItems(
    items: ContinenteCartItemInput[],
    store: ContinenteStoreSelection,
  ): Promise<AppliedCartBatch> {
    let session = this.#session();
    await this.#selectStore(session, store);
    session.store = store;
    this.ctx.storage.kv.put("session", session);
    let before = await this.getCartSnapshot();
    let issues: ContinenteCartIssue[] = [];
    let unavailable = new Set<string>();
    for (let item of items) {
      let response = await this.#request(session.cookies, new URL(`${CONTROLLER_BASE}Cart-AddProduct`), {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
          Origin: BASE_URL,
          Referer: `${BASE_URL}/`,
        },
        body: new URLSearchParams({ pid: item.productId, quantity: String(item.quantity) }),
      });
      let result = await response.json<RawMiniCart>();
      if (result.error || result.isProductInStock === false) unavailable.add(item.productId);
    }
    this.ctx.storage.kv.put("session", session);
    let cart = await this.getCartSnapshot();
    for (let item of items) {
      let previous = before.items.find((line) => line.productId === item.productId)?.quantity ?? 0;
      let current = cart.items.find((line) => line.productId === item.productId)?.quantity ?? 0;
      let accepted = Math.max(0, current - previous);
      if (accepted === 0) {
        issues.push({
          productId: item.productId,
          requestedQuantity: item.quantity,
          reason: unavailable.has(item.productId) ? "unavailable" : "not-found",
        });
      } else if (accepted !== item.quantity) {
        issues.push({ productId: item.productId, requestedQuantity: item.quantity,
          acceptedQuantity: accepted, reason: "quantity-adjusted" });
      }
    }
    return { cart, issues };
  }

  #session(): StoredSession {
    let session = this.ctx.storage.kv.get<StoredSession>("session");
    if (!session) throw new Error("Connect a Continente account before using the cart.");
    return session;
  }

  async #miniCart(session: StoredSession): Promise<RawMiniCart> {
    let response = await this.#request(
      session.cookies,
      new URL(`${CONTROLLER_BASE}Cart-MiniCartShow`),
      { headers: { Accept: "application/json" } },
    );
    let payload = await response.json<RawMiniCart>();
    return payload;
  }

  async #selectStore(session: StoredSession, store: ContinenteStoreSelection): Promise<void> {
    let coverageUrl = new URL(`${CONTROLLER_BASE}Stores-GetCoverageArea`);
    coverageUrl.searchParams.set("postalCode", store.postalCode);
    let coverageResponse = await this.#request(session.cookies, coverageUrl, {
      headers: { Accept: "application/json" },
    });
    let coverage = await coverageResponse.json<{
      error?: boolean;
      data?: { storeId?: number; physicalStoreId?: number; storeID?: number; areaID?: number };
    }>();
    let data = coverage.data;
    if (coverage.error || !data || !Number.isInteger(data.storeId)
      || !Number.isInteger(data.physicalStoreId) || !Number.isInteger(data.areaID)) {
      throw new Error("Continente could not resolve the selected store coverage area.");
    }
    let response = await this.#request(
      session.cookies,
      new URL(`${CONTROLLER_BASE}Stores-SetStoreContext`),
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        },
        body: new URLSearchParams({
          storeId: String(data.storeId),
          physicalStoreId: String(data.physicalStoreId),
          areaID: String(data.areaID),
          storeID: String(data.storeID ?? data.storeId),
          storeInfo: store.name,
          storePostalCode: store.postalCode,
          latitude: String(store.latitude),
          longitude: String(store.longitude),
          searchLatitude: String(store.latitude),
          searchLongitude: String(store.longitude),
          city: store.city,
          ID: store.id,
        }),
      },
    );
    let result = await response.json<{ error?: boolean }>();
    if (result.error) throw new Error("Continente rejected the selected store context.");
  }

  async #request(
    cookies: Record<string, string>,
    url: URL,
    init: RequestInit = {},
  ): Promise<Response> {
    let headers = new Headers(init.headers);
    headers.set("User-Agent", "Delorey-OS-Continente/1.0");
    let cookie = Object.entries(cookies).map(([name, value]) => `${name}=${value}`).join("; ");
    if (cookie) headers.set("Cookie", cookie);
    let response = await fetch(url, {
      ...init,
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    for (let setCookie of response.headers.getSetCookie()) {
      let pair = setCookie.split(";", 1)[0];
      let separator = pair.indexOf("=");
      if (separator <= 0) continue;
      let name = pair.slice(0, separator).trim();
      let value = pair.slice(separator + 1).trim();
      if (value) cookies[name] = value;
      else delete cookies[name];
    }
    if (!response.ok) {
      logger.warn("Continente storefront request failed", {
        event: "storefront.request.failed",
        status: response.status,
      });
      throw new Error(`Continente request failed with status ${response.status}.`);
    }
    return response;
  }
}
