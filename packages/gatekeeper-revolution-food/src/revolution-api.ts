import { parse } from "node-html-parser";
import type { PreparedMeal, PreparedMealCartItem } from "./types";

export const ORIGIN = "https://therevolutionfood.pt";
const CATEGORIES = ["carne-e-peixe", "vegan", "kids", "power-bowls"];
interface StoreProduct {
  id: number;
  parent?: number;
  name: string;
  type: string;
  variation?: string;
  is_in_stock: boolean;
  is_purchasable: boolean;
  prices: { price: string; currency_code: string; currency_minor_unit: number };
  images?: { thumbnail?: string; thumbnail_srcset?: string }[];
  variations?: { id: number; attributes: { name: string; value: string }[] }[];
}
const plain = (value: string) => parse(value).text.trim();
function price(product: StoreProduct): number {
  const result =
    Number(product.prices.price) / 10 ** product.prices.currency_minor_unit;
  if (
    product.prices.currency_code !== "EUR" ||
    !Number.isFinite(result) ||
    result < 0
  )
    throw new Error("Invalid menu price");
  return result;
}
export function normalizeProduct(
  product: StoreProduct,
  variants: StoreProduct[],
): PreparedMeal {
  const available = variants.filter(
    (v) => v.parent === product.id && v.is_in_stock && v.is_purchasable,
  );
  const normalized = available.map((v) => ({
    externalId: String(v.id),
    label: plain(v.variation || v.name),
    price: price(v),
    attributes: Object.fromEntries(
      (
        product.variations?.find((item) => item.id === v.id)?.attributes ?? []
      ).map((a) => [a.name, a.value]),
    ),
  }));
  return {
    provider: "revolution-food",
    externalId: String(product.id),
    name: plain(product.name),
    imageUrl:
      product.images?.[0]?.thumbnail_srcset
        ?.split(",")
        .map((value) => value.trim().split(/\s+/))
        .find(([, size]) => size === "150w")?.[0] ??
      product.images?.[0]?.thumbnail,
    variants: normalized,
    priceFrom: normalized.length
      ? Math.min(...normalized.map((v) => v.price))
      : price(product),
  };
}
async function request(path: string): Promise<Response> {
  const url = new URL(path, ORIGIN);
  if (
    url.origin !== ORIGIN ||
    !/^\/(wp-json\/wc\/store\/v1\/|categoria-menu\/|menu\/|wp-content\/uploads\/)/.test(
      url.pathname,
    )
  )
    throw new Error("Unsupported provider URL");
  const response = await fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
    headers: { Accept: "application/json, text/html, image/*" },
  });
  if (!response.ok)
    throw new Error(`Revolution request failed (${response.status})`);
  return response;
}
async function boundedBytes(
  response: Response,
  limit: number,
): Promise<Uint8Array> {
  if (!response.body) throw new Error("Empty provider response");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel();
        throw new Error("Provider response too large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}
async function fetchHtml(path: string): Promise<string> {
  return new TextDecoder().decode(
    await boundedBytes(await request(path), 4_000_000),
  );
}
async function json<T>(path: string): Promise<T> {
  const response = await request(path);
  if (Number(response.headers.get("x-wp-totalpages") ?? 1) > 1)
    throw new Error("Menu exceeds supported page size");
  const body = new TextDecoder().decode(
    await boundedBytes(response, 4_000_000),
  );
  try {
    return JSON.parse(body) as T;
  } catch {
    throw new Error("Invalid provider JSON");
  }
}
async function storeMenu(): Promise<PreparedMeal[]> {
  const categories = await json<{ id: number; slug: string }[]>(
    "/wp-json/wc/store/v1/products/categories?per_page=100",
  );
  const ids = categories
    .filter((c) => CATEGORIES.includes(c.slug))
    .map((c) => c.id);
  if (!ids.length) throw new Error("Menu categories unavailable");
  const products = await json<StoreProduct[]>(
    `/wp-json/wc/store/v1/products?category=${ids.join(",")}&stock_status=instock&per_page=100`,
  );
  const variantIds = products.flatMap((p) =>
    (p.variations ?? []).map((v) => v.id),
  );
  const variants: StoreProduct[] = [];
  for (let offset = 0; offset < variantIds.length; offset += 50) {
    variants.push(
      ...(await json<StoreProduct[]>(
        `/wp-json/wc/store/v1/products?type=variation&include=${variantIds.slice(offset, offset + 50).join(",")}&per_page=100`,
      )),
    );
  }
  return products
    .filter((p) => p.is_in_stock && p.is_purchasable)
    .map((p) => ({ p, meal: normalizeProduct(p, variants) }))
    .filter(({ p, meal }) => p.type !== "variable" || meal.variants.length > 0)
    .map(({ meal }) => meal);
}
export function parseMealPage(html: string): PreparedMeal {
  const root = parse(html);
  const form = root.querySelector("form.variations_form");
  const title = root.querySelector(".product_title");
  if (!form || !title) throw new Error("Menu page does not expose variants");
  const id = form.getAttribute("data-product_id");
  if (!id || !/^\d+$/.test(id)) throw new Error("Missing product ID");
  const encoded = form.getAttribute("data-product_variations") ?? "";
  const rows = JSON.parse(parse(`<span>${encoded}</span>`).text) as {
    variation_id: number;
    display_price: number;
    is_in_stock: boolean;
    is_purchasable: boolean;
    attributes: Record<string, string>;
  }[];
  const variants = rows
    .filter((v) => v.is_in_stock && v.is_purchasable)
    .map((v) => {
      const labels = Object.entries(v.attributes).map(([key, value]) => {
        const select = form
          .querySelectorAll("select")
          .find((s) => s.getAttribute("name") === key);
        return (
          select
            ?.querySelectorAll("option")
            .find((o) => o.getAttribute("value") === value)
            ?.text.trim() || value
        );
      });
      if (!Number.isFinite(v.display_price) || v.display_price < 0)
        throw new Error("Invalid menu price");
      return {
        externalId: String(v.variation_id),
        label: labels.join(" · "),
        price: v.display_price,
        attributes: v.attributes,
      };
    });
  if (!variants.length) throw new Error("Meal unavailable");
  return {
    provider: "revolution-food",
    externalId: id,
    name: title.text.trim(),
    variants,
    priceFrom: Math.min(...variants.map((v) => v.price)),
    imageUrl: root
      .querySelector(".woocommerce-product-gallery__image img")
      ?.getAttribute("src"),
  };
}
async function htmlMenu(): Promise<PreparedMeal[]> {
  const links = new Set<string>();
  for (const category of CATEGORIES) {
    const root = parse(
      await (await request(`/categoria-menu/${category}/`)).text(),
    );
    for (const link of root.querySelectorAll(
      "a.woocommerce-LoopProduct-link",
    )) {
      const href = link.getAttribute("href");
      if (href && new URL(href, ORIGIN).origin === ORIGIN) links.add(href);
    }
  }
  if (!links.size || links.size > 50) throw new Error("Menu unavailable");
  const meals: PreparedMeal[] = [];
  for (const link of links) {
    const page = await fetchHtml(link);
    // Simple snacks have no variant form and are not meal options in this fallback.
    if (parse(page).querySelector("form.variations_form"))
      meals.push(parseMealPage(page));
  }
  return meals;
}
async function thumbnail(url?: string): Promise<string | undefined> {
  if (!url) return undefined;
  try {
    const response = await request(url);
    const mime = response.headers.get("content-type")?.split(";")[0];
    if (!mime || !["image/jpeg", "image/png", "image/webp"].includes(mime))
      return undefined;
    const bytes = await boundedBytes(response, 85000);
    if (bytes.length > 85000) return undefined;
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return `data:${mime};base64,${btoa(binary)}`;
  } catch {
    return undefined;
  }
}
export async function fetchMenu(includeImages = true): Promise<PreparedMeal[]> {
  let meals: PreparedMeal[];
  try {
    meals = await storeMenu();
  } catch {
    meals = await htmlMenu();
  }
  if (includeImages)
    for (const meal of meals) meal.imageUrl = await thumbnail(meal.imageUrl);
  else for (const meal of meals) delete meal.imageUrl;
  return meals;
}
export function groupCartItems(
  items: PreparedMealCartItem[],
  meals: PreparedMeal[],
): { id: string; quantity: number }[] {
  if (!items.length || items.length > 100)
    throw new Error("Escolhe entre 1 e 100 refeições.");
  const grouped = new Map<string, number>();
  for (const item of items) {
    if (
      !Number.isSafeInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > 100
    )
      throw new Error("Quantidade inválida.");
    const meal = meals.find((m) => m.externalId === item.productId);
    if (!meal)
      throw new Error("Uma refeição já não está disponível. Atualiza o menu.");
    if (
      meal.variants.length
        ? !meal.variants.some((v) => v.externalId === item.variantId)
        : item.variantId !== undefined
    )
      throw new Error("Escolhe uma opção disponível.");
    const id = item.variantId ?? item.productId;
    if (!/^\d+$/.test(id)) throw new Error("Produto inválido.");
    const quantity = (grouped.get(id) ?? 0) + item.quantity;
    if (quantity > 100) throw new Error("Quantidade máxima excedida.");
    grouped.set(id, quantity);
  }
  return [...grouped].map(([id, quantity]) => ({ id, quantity }));
}
