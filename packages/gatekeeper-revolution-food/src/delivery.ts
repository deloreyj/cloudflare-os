import { parse } from "node-html-parser";
import { ORIGIN } from "./revolution-api";
import type {
  DeliveryOptions,
  DeliverySelection,
  DeliveryWindow,
} from "./types";

/** Isolated anonymous provider session. Never uses the household's browser credentials. */
export class ProviderSession {
  #cookies = new Map<string, string>();
  token?: string;
  constructor(token?: string) {
    this.token = token;
  }
  async request(
    path: string,
    body?: Record<string, unknown> | URLSearchParams,
  ): Promise<Response> {
    if (
      !/^\/(wp-admin\/admin-post\.php|wp-json\/wc\/store\/v1\/cart(?:\/[a-z-]+)?|encomendar\/)$/u.test(
        path,
      )
    )
      throw new Error("Unsupported delivery endpoint");
    const headers: Record<string, string> = {
      Accept: "application/json, text/html",
    };
    if (this.#cookies.size)
      headers.Cookie = [...this.#cookies]
        .map(([key, value]) => `${key}=${value}`)
        .join("; ");
    if (this.token && path.startsWith("/wp-json/"))
      headers["Cart-Token"] = this.token;
    if (body)
      headers["Content-Type"] =
        body instanceof URLSearchParams
          ? "application/x-www-form-urlencoded"
          : "application/json";
    const response = await fetch(ORIGIN + path, {
      method: body ? "POST" : "GET",
      headers,
      body:
        body instanceof URLSearchParams
          ? body.toString()
          : body
            ? JSON.stringify(body)
            : undefined,
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
    });
    for (const line of response.headers.getSetCookie()) {
      const pair = line.split(";", 1)[0];
      const equals = pair.indexOf("=");
      if (
        equals > 0 &&
        /^[a-zA-Z0-9_]+$/.test(pair.slice(0, equals)) &&
        pair.length < 4096
      )
        this.#cookies.set(pair.slice(0, equals), pair.slice(equals + 1));
    }
    if (response.status >= 300 && response.status < 400) {
      const target = new URL(response.headers.get("location") ?? "", ORIGIN);
      if (
        path === "/wp-admin/admin-post.php" &&
        target.origin === ORIGIN &&
        target.pathname === "/encomendar/"
      ) {
        await response.body?.cancel();
        return this.request("/encomendar/");
      }
      await response.body?.cancel();
      throw new Error("A Revolution não aceitou a seleção de entrega.");
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Revolution request failed (${response.status})`);
    }
    return response;
  }
  async text(response: Response): Promise<string> {
    if (!response.body) throw new Error("Empty provider response");
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        length += part.value.length;
        if (length > 4_000_000) {
          await reader.cancel();
          throw new Error("Provider response too large");
        }
        chunks.push(part.value);
      }
    } finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    return new TextDecoder().decode(bytes);
  }
  async cart(path = "", body?: Record<string, unknown>): Promise<ProviderCart> {
    const response = await this.request(
      "/wp-json/wc/store/v1/cart" + path,
      body,
    );
    const token = response.headers.get("Cart-Token");
    if (token) this.token = token;
    try {
      return JSON.parse(await this.text(response)) as ProviderCart;
    } catch {
      throw new Error("Invalid provider cart response");
    }
  }
}
export function normalizePostalCode(value: string): string {
  const digits = value.trim().replace(/\s|-/g, "");
  if (!/^\d{7}$/.test(digits))
    throw new Error("Introduza um código postal válido (0000-000).");
  return `${digits.slice(0, 4)}-${digits.slice(4)}`;
}
export function parseDeliveryOptions(
  html: string,
  postalCode: string,
): DeliveryOptions {
  const document = parse(html);
  const windows = document
    .querySelectorAll('select[name="shipping_method"] option')
    .flatMap((option) => {
      const rateId = option.getAttribute("value");
      const label = option.text.trim();
      return rateId && /^[a-z_]+:\d+$/.test(rateId) && label
        ? [{ externalId: `${rateId}|${label}`, label }]
        : [];
    });
  return {
    postalCode,
    windows,
    available: windows.length > 0,
    message: windows.length
      ? undefined
      : "Não há entregas disponíveis para este código postal.",
  };
}
export async function deliveryOptions(
  postalCode: string,
  session = new ProviderSession(),
): Promise<DeliveryOptions> {
  const normalized = normalizePostalCode(postalCode);
  const response = await session.request(
    "/wp-admin/admin-post.php",
    new URLSearchParams({
      action: "fpostcode",
      cz_cp4: normalized.slice(0, 4),
      cz_cp3: normalized.slice(5),
    }),
  );
  return parseDeliveryOptions(await session.text(response), normalized);
}
interface ProviderCart {
  items: { id: number; key: string; quantity: number }[];
  shipping_address?: { postcode?: string };
  shipping_rates?: {
    package_id: number;
    shipping_rates: { rate_id: string; selected: boolean; name: string }[];
  }[];
}
/** Prepares and verifies a private anonymous cart. Checkpointing its token makes retries idempotent. */
export async function populateCart(
  lines: { id: string; quantity: number }[],
  delivery: DeliverySelection,
  token: string | undefined,
  checkpoint: (token: string) => void,
): Promise<{ checkoutUrl: string; window: DeliveryWindow }> {
  const session = new ProviderSession(token);
  const options = await deliveryOptions(delivery.postalCode, session);
  const window = options.windows.find(
    (w) => w.externalId === delivery.windowId,
  );
  if (!window)
    throw new Error("Esta entrega já não está disponível. Escolha outra data.");
  const rateId = window.externalId.split("|", 1)[0];
  const shipping = await session.request(
    "/wp-admin/admin-post.php",
    new URLSearchParams({ action: "fshipping", shipping_method: rateId }),
  );
  await shipping.body?.cancel();
  let cart = await session.cart();
  if (!session.token)
    throw new Error("A Revolution não forneceu uma sessão de carrinho.");
  checkpoint(session.token);
  await session.cart("/update-customer", {
    shipping_address: {
      postcode: options.postalCode,
      country: "PT",
      city: delivery.city,
    },
    billing_address: {
      postcode: options.postalCode,
      country: "PT",
      city: delivery.city,
    },
  });
  for (const line of lines) {
    const existing = cart.items.find((item) => String(item.id) === line.id);
    if (existing?.quantity === line.quantity) continue;
    cart = existing
      ? await session.cart("/update-item", {
          key: existing.key,
          quantity: line.quantity,
        })
      : await session.cart("/add-item", {
          id: Number(line.id),
          quantity: line.quantity,
        });
  }
  cart = await session.cart();
  const packages = cart.shipping_rates ?? [];
  if (!packages.length) throw new Error("Não foi possível calcular a entrega.");
  for (const pack of packages) {
    if (!pack.shipping_rates.some((rate) => rate.rate_id === rateId))
      throw new Error("A entrega escolhida deixou de estar disponível.");
    cart = await session.cart("/select-shipping-rate", {
      package_id: pack.package_id,
      rate_id: rateId,
    });
  }
  if (
    cart.items.length !== lines.length ||
    lines.some(
      (line) =>
        !cart.items.some(
          (item) =>
            String(item.id) === line.id && item.quantity === line.quantity,
        ),
    ) ||
    cart.shipping_address?.postcode !== options.postalCode ||
    !cart.shipping_rates?.every((pack) =>
      pack.shipping_rates.some(
        (rate) => rate.rate_id === rateId && rate.selected,
      ),
    )
  )
    throw new Error("Não foi possível confirmar o carrinho completo.");
  return {
    checkoutUrl: `${ORIGIN}/finalizar-compra/?session=${encodeURIComponent(session.token)}`,
    window,
  };
}
