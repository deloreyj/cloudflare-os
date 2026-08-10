import { parse, type HTMLElement } from "node-html-parser";
import { createLogger } from "@gadgets/backend-utils/logger";
import type {
  CategoryBrowseOptions,
  ContinenteFlyer,
  ContinenteStore,
  ContinenteStoreSelection,
  DietaryRequirement,
  NutritionInformation,
  Nutrient,
  ProductDetails,
  ProductImage,
  ProductPage,
  ProductSearchOptions,
  ProductSort,
  ProductSummary,
  UnitPrice,
} from "./types.js";

const BASE_URL = "https://www.continente.pt";
const REQUEST_TIMEOUT_MS = 15_000;
const PRODUCT_IMAGE_SIZE = 512;
const MAX_PRODUCT_IMAGE_BYTES = 2_000_000;

type ContinenteImageCandidate = {
  tag: string;
  src?: string;
  dataSrc?: string;
  srcset?: string;
  dataSrcset?: string;
  dataLazy?: string;
  dataOriginal?: string;
};

type ContinenteLogFields = {
  vendorId: string;
  requestUrl: string;
  responseUrl: string;
  status: number;
  statusText: string;
  contentType: string | null;
  contentLength: string | null;
  cfRay: string | null;
  redirected: boolean;
  durationMs: number;
  responseChars: number;
  responseBytes: number;
  offset: number;
  limit: number;
  reportedTotal: number;
  tileCount: number;
  parsedProductCount: number;
  productsWithImages: number;
  tileIndex: number;
  tileClass: string;
  impressionPresent: boolean;
  impressionLength: number;
  productId: string;
  productName: string;
  productBrand: string;
  productCategory: string;
  productVariant: string;
  productPrice: number;
  imageUrl: string;
  imageCandidates: ContinenteImageCandidate[];
  hasProductId: boolean;
  hasProductName: boolean;
  hasProductPrice: boolean;
};

const logger = createLogger<ContinenteLogFields>({
  component: "gatekeeper.continente",
  vendorId: "continente",
});

const SORT_RULES: Record<ProductSort, string> = {
  relevance: "Continente",
  "price-low-to-high": "price-low-to-high",
  "price-high-to-low": "price-high-to-low",
  "unit-price-low-to-high": "price-per-capacity-ascending",
  "name-a-to-z": "product-name-ascending",
  "name-z-to-a": "product-name-descending",
};

const DIETARY_FILTERS: Record<DietaryRequirement, [string, string]> = {
  vegan: ["food.Vegan", "Produto Vegan"],
  vegetarian: ["food.Vegetarian", "Produto Vegetariano"],
  "gluten-free": ["food.GlutenFree", "Produto Sem Glúten"],
  "lactose-free": ["food.LactoseFree", "Produto Sem Lactose"],
  "sugar-free": ["food.SugarFree", "Produto Sem Adição de Açúcar"],
  organic: ["food.Biologic", "Produto Biológico"],
};

type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

type NormalizedProductSearchOptions = Required<Omit<ProductSearchOptions, "store">> & {
  store?: ContinenteStoreSelection;
};

type StoreCoverage = {
  data?: {
    channelId?: number;
    storeId?: number;
    physicalStoreId?: number;
    storeID?: number;
    areaID?: number;
  };
  error?: boolean;
};

type RawSearchProduct = {
  id: string;
  name: string;
  price: number;
  brand?: string;
  category?: string;
  variant?: string;
};

type RawProduct = {
  id?: string;
  productName?: string;
  brand?: string;
  shortDescription?: string;
  rating?: number;
  available?: boolean;
  online?: boolean;
  productURL?: string;
  measurementNote?: string;
  minOrderQuantity?: number;
  maxOrderQuantity?: number;
  gtmCategoryPath?: string;
  nutritionalInfoUrlString?: string;
  price?: {
    sales?: { value?: number; currency?: string; formatted?: string };
    list?: { value?: number } | null;
    onlineTo?: string | null;
  };
  pricePerUnit?: {
    primaryPrice?: { price?: { value?: number; formatted?: string }; unit?: string };
    secondaryPrice?: { price?: string; value?: string; unit?: string };
  };
  category?: {
    primaryCategoryId?: string;
    primaryCategoryDisplayName?: string;
    primaryCategoryTopLevelProductCategoryId?: string;
    primaryCategoryTopLevelProductCategoryDisplayName?: string;
  };
  badgeInfo?: {
    general?: { title?: string } | null;
    promo?: { title?: string } | null;
    pictograms?: { title?: string }[];
  };
  productTileImage?: { url?: string };
  quickViewImages?: { url?: string }[];
  pdpImages?: { url?: string }[];
};

type RawStore = {
  ID?: string;
  id?: string;
  name?: string;
  address1?: string;
  address?: string;
  city?: string;
  postalCode?: string;
  latitude?: number;
  longitude?: number;
  phone?: string;
  storeHours?: string;
  isPickupStore?: boolean;
  isGalpStore?: boolean;
};

/** Product data plus the opaque parameters needed for a nutrition request. */
export interface ProductRecord {
  /** Agent-facing product details. */
  details: ProductDetails;
  /** Nutrition endpoint parameters, when the product supplies them. */
  nutrition?: { ean: string; supplierId: string };
}

function formatEuros(amount: number): string {
  return new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" }).format(amount);
}

function parseUnitPrice(formatted: string): UnitPrice | undefined {
  let value = formatted.trim();
  if (!value) return undefined;
  let match = value.match(/([\d.,]+)\s*€\s*\/\s*(.+)$/i);
  let amount = match ? Number(match[1].replace(",", ".")) : undefined;
  return {
    ...(Number.isFinite(amount) ? { amount } : {}),
    ...(match?.[2] ? { unit: match[2].trim() } : {}),
    formatted: value,
  };
}

function readField(root: HTMLElement, selector: string): string | undefined {
  let element = root.querySelector(selector);
  if (!element) return undefined;
  let value = (element.querySelector(".mb-20") ?? element).text.replace(/\s+/g, " ").trim();
  return value || undefined;
}

function radians(degrees: number): number {
  return degrees * Math.PI / 180;
}

function distanceKm(fromLat: number, fromLon: number, toLat: number, toLon: number): number {
  let latDelta = radians(toLat - fromLat);
  let lonDelta = radians(toLon - fromLon);
  let a = Math.sin(latDelta / 2) ** 2
    + Math.cos(radians(fromLat)) * Math.cos(radians(toLat)) * Math.sin(lonDelta / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** HTTP adapter for Continente's public storefront endpoints. */
export class ContinenteApi {
  readonly #fetch: Fetch;

  /** Creates an adapter, optionally with an injected fetch implementation for tests. */
  constructor(fetcher?: Fetch) {
    this.#fetch = fetcher ?? ((input, init) => globalThis.fetch(input, init));
  }

  /** Searches the public product catalog. */
  async searchProducts(query: string, options: NormalizedProductSearchOptions): Promise<ProductPage> {
    let url = this.#controllerUrl("Search-ShowAjax");
    url.searchParams.set("q", query);
    url.searchParams.set("cgid", "col-produtos");
    url.searchParams.set("start", String(options.offset));
    url.searchParams.set("sz", String(options.limit));
    url.searchParams.set("pmin", String(options.minPrice));
    url.searchParams.set("srule", SORT_RULES[options.sort]);
    if (Number.isFinite(options.maxPrice)) url.searchParams.set("pmax", String(options.maxPrice));

    let filterIndex = 1;
    if (options.brand) {
      url.searchParams.set("prefn1", "brand");
      url.searchParams.set("prefv1", options.brand);
      filterIndex++;
    }
    for (let requirement of options.dietaryRequirements) {
      let [name, value] = DIETARY_FILTERS[requirement];
      url.searchParams.set(`prefn${filterIndex}`, name);
      url.searchParams.set(`prefv${filterIndex}`, value);
      filterIndex++;
    }

    let cookie = options.store ? await this.#selectStore(options.store) : undefined;
    return this.#parseProductPage(
      await this.#getText(url, "text/html", cookie ? { headers: { Cookie: cookie } } : undefined),
      options.offset,
      options.limit,
    );
  }

  /** Browses one category in the public product catalog. */
  async browseCategory(
    categoryId: string,
    options: Required<CategoryBrowseOptions>,
  ): Promise<ProductPage> {
    let url = this.#controllerUrl("Search-ShowAjax");
    url.searchParams.set("cgid", categoryId);
    url.searchParams.set("start", String(options.offset));
    url.searchParams.set("sz", String(options.limit));
    url.searchParams.set("srule", SORT_RULES[options.sort]);
    return this.#parseProductPage(
      await this.#getText(url, "text/html"), options.offset, options.limit,
    );
  }

  /** Gets current details and nutrition lookup parameters for one product. */
  async getProduct(productId: string): Promise<ProductRecord> {
    let url = this.#controllerUrl("Product-Variation");
    url.searchParams.set("pid", productId);
    let payload = await this.#getJson<{ product?: RawProduct }>(url);
    let product = payload.product;
    let id = product?.id;
    let name = product?.productName;
    let amount = product?.price?.sales?.value;
    if (!product || !id || !name || typeof amount !== "number") {
      throw new Error("Continente returned an invalid product response.");
    }

    let nutritionUrl = product.nutritionalInfoUrlString
      ? new URL(product.nutritionalInfoUrlString, BASE_URL)
      : undefined;
    let ean = nutritionUrl?.searchParams.get("ean") || undefined;
    let supplierId = nutritionUrl?.searchParams.get("supplierid") || undefined;
    let promotionEndsAt = product.price?.onlineTo ? new Date(product.price.onlineTo) : undefined;
    if (promotionEndsAt && Number.isNaN(promotionEndsAt.getTime())) promotionEndsAt = undefined;

    let secondary = product.pricePerUnit?.secondaryPrice;
    let primary = product.pricePerUnit?.primaryPrice;
    let unitPrice = secondary?.price
      ? parseUnitPrice(`${secondary.price}/${secondary.unit ?? ""}`)
      : primary?.price?.value !== undefined
        ? {
            amount: primary.price.value,
            unit: primary.unit,
            formatted: `${primary.price.formatted ?? primary.price.value}/${primary.unit ?? ""}`,
          }
        : undefined;
    let category = product.category ?? {};
    let badges = [
      product.badgeInfo?.general?.title,
      product.badgeInfo?.promo?.title,
      ...(product.badgeInfo?.pictograms ?? []).map((badge) => badge.title),
    ].filter((badge): badge is string => Boolean(badge));
    let imageUrls = [
      ...(product.pdpImages ?? []).map((image) => image.url),
      ...(product.quickViewImages ?? []).map((image) => image.url),
      product.productTileImage?.url,
    ].filter((image): image is string => Boolean(image));

    return {
      details: {
        id,
        name,
        brand: product.brand ?? "",
        ...(product.shortDescription ? { description: product.shortDescription } : {}),
        ...(typeof product.rating === "number" ? { rating: product.rating } : {}),
        available: product.available ?? false,
        availableOnline: product.online ?? false,
        price: {
          amount,
          currency: "EUR",
          formatted: product.price?.sales?.formatted || formatEuros(amount),
          ...(typeof product.price?.list?.value === "number"
            ? { regularAmount: product.price.list.value }
            : {}),
          ...(promotionEndsAt ? { promotionEndsAt } : {}),
        },
        ...(unitPrice ? { unitPrice } : {}),
        ...(product.measurementNote ? { packageDescription: product.measurementNote } : {}),
        ...(typeof product.minOrderQuantity === "number"
          ? { minimumOrderQuantity: product.minOrderQuantity }
          : {}),
        ...(typeof product.maxOrderQuantity === "number"
          ? { maximumOrderQuantity: product.maxOrderQuantity }
          : {}),
        ...(ean ? { ean } : {}),
        category: {
          id: category.primaryCategoryId ?? "",
          name: category.primaryCategoryDisplayName ?? "",
          topLevelId: category.primaryCategoryTopLevelProductCategoryId ?? "",
          topLevelName: category.primaryCategoryTopLevelProductCategoryDisplayName ?? "",
          ...(product.gtmCategoryPath ? { path: product.gtmCategoryPath } : {}),
        },
        badges: [...new Set(badges)],
        imageUrls: [...new Set(imageUrls)],
        url: product.productURL || `${BASE_URL}/pesquisa/?q=${encodeURIComponent(id)}`,
        nutritionAvailable: Boolean(ean && supplierId),
      },
      ...(ean && supplierId ? { nutrition: { ean, supplierId } } : {}),
    };
  }

  /** Gets nutritional information using a previously loaded product record. */
  async getNutrition(record: ProductRecord): Promise<NutritionInformation | null> {
    if (!record.nutrition) return null;
    let url = this.#controllerUrl("Product-ProductNutritionalInfoTab");
    url.searchParams.set("pid", record.details.id);
    url.searchParams.set("ean", record.nutrition.ean);
    url.searchParams.set("supplierid", record.nutrition.supplierId);
    url.searchParams.set("enabledce", "true");
    let root = parse(await this.#getText(url, "text/html"));

    let nutrients: Nutrient[] = [];
    for (let row of root.querySelectorAll(".nutrients-row")) {
      let cells = row.querySelectorAll(".nutrients-cell").map((cell) => cell.text.trim());
      if (cells.length < 3 || cells[0].toLowerCase() === "nutriente") continue;
      let value = Number(cells[1].replace(",", "."));
      if (cells[0] && Number.isFinite(value)) {
        nutrients.push({ name: cells[0], value, unit: cells[2] });
      }
    }

    let netContent = [readField(root, ".net-content"), readField(root, ".net-content--uom")]
      .filter(Boolean).join(" ") || undefined;
    let servingSize = [readField(root, ".serving-size"), readField(root, ".serving-size--uom")]
      .filter(Boolean).join(" ") || undefined;
    return {
      ...(readField(root, ".regulated-product-name")
        ? { regulatedName: readField(root, ".regulated-product-name") }
        : {}),
      ...(readField(root, ".ingredients") ? { ingredients: readField(root, ".ingredients") } : {}),
      ...(readField(root, ".allergen-statement")
        ? { allergens: readField(root, ".allergen-statement") }
        : {}),
      ...(readField(root, ".country-origin")
        ? { countryOfOrigin: readField(root, ".country-origin") }
        : {}),
      ...(readField(root, ".storage-instruction")
        ? { storageInstructions: readField(root, ".storage-instruction") }
        : {}),
      ...(readField(root, ".preparation-instructions")
        ? { preparationInstructions: readField(root, ".preparation-instructions") }
        : {}),
      ...(netContent ? { netContent } : {}),
      ...(readField(root, ".net-weight") ? { netWeight: readField(root, ".net-weight") } : {}),
      ...(servingSize ? { servingSize } : {}),
      ...(readField(root, ".contact-information--name")
        ? { producerName: readField(root, ".contact-information--name") }
        : {}),
      ...(readField(root, ".contact-information--address")
        ? { producerAddress: readField(root, ".contact-information--address") }
        : {}),
      ...(readField(root, ".daily-value-intake-reference")
        ? { referenceIntake: readField(root, ".daily-value-intake-reference") }
        : {}),
      nutrients,
    };
  }

  /** Downloads the preferred product image as bounded binary data. */
  async getProductImage(record: ProductRecord): Promise<ProductImage | null> {
    let source = record.details.imageUrls[0];
    if (!source) return null;
    let url = new URL(source, BASE_URL);
    if (url.protocol !== "https:" || url.hostname !== "www.continente.pt") {
      throw new Error("Continente returned an unsupported product image URL.");
    }
    if (url.pathname.includes("/dw/image/")) {
      url.searchParams.set("sw", String(PRODUCT_IMAGE_SIZE));
      url.searchParams.set("sh", String(PRODUCT_IMAGE_SIZE));
    }

    let startedAt = Date.now();
    let response = await this.#fetch(url, {
      headers: { Accept: "image/*", "User-Agent": "Delorey-OS-Continente/1.0" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    let responseFields = {
      requestUrl: url.toString(),
      responseUrl: response.url,
      status: response.status,
      statusText: response.statusText,
      contentType: response.headers.get("content-type"),
      contentLength: response.headers.get("content-length"),
      cfRay: response.headers.get("cf-ray"),
      redirected: response.redirected,
      durationMs: Date.now() - startedAt,
    };
    if (!response.ok) {
      logger.error("Continente product image request failed", {
        event: "continente.http.image.failed",
        ...responseFields,
      });
      throw new Error(`Continente image request failed with status ${response.status}.`);
    }

    let contentType = response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
    if (!contentType?.startsWith("image/")) {
      throw new Error("Continente product image response was not an image.");
    }
    let declaredLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > MAX_PRODUCT_IMAGE_BYTES) {
      throw new Error("Continente product image exceeds the 2 MB limit.");
    }
    let data = await response.arrayBuffer();
    if (data.byteLength > MAX_PRODUCT_IMAGE_BYTES) {
      throw new Error("Continente product image exceeds the 2 MB limit.");
    }
    logger.info("Continente product image received", {
      event: "continente.http.image.received",
      ...responseFields,
      responseBytes: data.byteLength,
    });
    return { contentType, data };
  }

  /** Finds stores near a location. */
  async findStores(latitude: number, longitude: number, radiusKm: number): Promise<ContinenteStore[]> {
    let url = this.#controllerUrl("Stores-FindStores");
    url.searchParams.set("lat", String(latitude));
    url.searchParams.set("long", String(longitude));
    url.searchParams.set("radius", String(radiusKm));
    let payload = await this.#getJson<{ stores?: RawStore[] }>(url);
    return (payload.stores ?? []).map((store) => {
      let storeLatitude = store.latitude ?? 0;
      let storeLongitude = store.longitude ?? 0;
      return {
        id: store.ID ?? store.id ?? "",
        name: store.name ?? "",
        address: store.address1 ?? store.address ?? "",
        city: store.city ?? "",
        postalCode: store.postalCode ?? "",
        latitude: storeLatitude,
        longitude: storeLongitude,
        distanceKm: distanceKm(latitude, longitude, storeLatitude, storeLongitude),
        ...(store.phone ? { phone: store.phone } : {}),
        ...(store.storeHours ? { openingHours: store.storeHours } : {}),
        supportsPickup: store.isPickupStore ?? false,
        isGalpLocation: store.isGalpStore ?? false,
      };
    }).toSorted((left, right) => left.distanceKm - right.distanceKm);
  }

  /** Lists currently published flyers. */
  async listFlyers(): Promise<ContinenteFlyer[]> {
    let root = parse(await this.#getText(new URL("/folhetos/", BASE_URL), "text/html"));
    return root.querySelectorAll(".ipaper-tile").flatMap((tile) => {
      let link = tile.querySelector("a.ipaper-tile--image-link")?.getAttribute("href");
      if (!link) return [];
      let url = new URL(link, BASE_URL).toString();
      let id = new URL(url).pathname.replace(/\/+$/, "").split("/").pop();
      if (!id) return [];
      let title = tile.querySelector(".ipaper-tile--title")?.text.trim() ?? "";
      let description = tile.querySelector(".ipaper-tile--description")?.text.trim();
      let imageUrl = tile.querySelector("img[data-src]")?.getAttribute("data-src");
      return [{
        id,
        title,
        ...(description ? { description } : {}),
        url,
        ...(imageUrl ? { imageUrl: new URL(imageUrl, BASE_URL).toString() } : {}),
      }];
    });
  }

  #controllerUrl(controller: string): URL {
    return new URL(
      `/on/demandware.store/Sites-continente-Site/default/${controller}`,
      BASE_URL,
    );
  }

  async #selectStore(store: ContinenteStoreSelection): Promise<string> {
    let cookies = new Map<string, string>();
    let request = async (url: URL, init?: RequestInit): Promise<Response> => {
      let headers = new Headers(init?.headers);
      headers.set("Accept", "application/json");
      headers.set("User-Agent", "Delorey-OS-Continente/1.0");
      if (cookies.size > 0) headers.set("Cookie", this.#cookieHeader(cookies));
      let response = await this.#fetch(url, {
        ...init,
        headers,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      this.#mergeCookies(cookies, response.headers.getSetCookie());
      if (!response.ok) {
        throw new Error(`Continente store selection failed with status ${response.status}.`);
      }
      return response;
    };

    await request(new URL("/", BASE_URL), { headers: { Accept: "text/html" } });
    let coverageUrl = this.#controllerUrl("Stores-GetCoverageArea");
    coverageUrl.searchParams.set("postalCode", store.postalCode);
    let coverage = await (await request(coverageUrl)).json<StoreCoverage>();
    let data = coverage.data;
    if (coverage.error || !data || !Number.isInteger(data.storeId)
      || !Number.isInteger(data.physicalStoreId) || !Number.isInteger(data.areaID)) {
      throw new Error("Continente could not resolve the selected store coverage area.");
    }

    let body = new URLSearchParams({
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
    });
    let response = await request(this.#controllerUrl("Stores-SetStoreContext"), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body,
    });
    let result = await response.json<{ error?: boolean }>();
    if (result.error) throw new Error("Continente rejected the selected store context.");
    return this.#cookieHeader(cookies);
  }

  #mergeCookies(cookies: Map<string, string>, setCookies: string[]): void {
    for (let setCookie of setCookies) {
      let pair = setCookie.split(";", 1)[0];
      let separator = pair.indexOf("=");
      if (separator <= 0) continue;
      cookies.set(pair.slice(0, separator).trim(), pair.slice(separator + 1).trim());
    }
  }

  #cookieHeader(cookies: Map<string, string>): string {
    return [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
  }

  async #getText(url: URL, accept: string, init?: RequestInit): Promise<string> {
    let startedAt = Date.now();
    let headers = new Headers(init?.headers);
    headers.set("Accept", accept);
    headers.set("User-Agent", "Delorey-OS-Continente/1.0");
    let response = await this.#fetch(url, {
      ...init,
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    let responseFields = {
      requestUrl: url.toString(),
      responseUrl: response.url,
      status: response.status,
      statusText: response.statusText,
      contentType: response.headers.get("content-type"),
      contentLength: response.headers.get("content-length"),
      cfRay: response.headers.get("cf-ray"),
      redirected: response.redirected,
      durationMs: Date.now() - startedAt,
    };
    if (!response.ok) {
      logger.error("Continente HTTP request failed", {
        event: "continente.http.failed",
        ...responseFields,
      });
      throw new Error(`Continente request failed with status ${response.status}.`);
    }
    let text = await response.text();
    logger.info("Continente text response received", {
      event: "continente.http.text.received",
      ...responseFields,
      responseChars: text.length,
    });
    return text;
  }

  async #getJson<T>(url: URL): Promise<T> {
    let startedAt = Date.now();
    let response = await this.#fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "Delorey-OS-Continente/1.0" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    let responseFields = {
      requestUrl: url.toString(),
      responseUrl: response.url,
      status: response.status,
      statusText: response.statusText,
      contentType: response.headers.get("content-type"),
      contentLength: response.headers.get("content-length"),
      cfRay: response.headers.get("cf-ray"),
      redirected: response.redirected,
      durationMs: Date.now() - startedAt,
    };
    if (!response.ok) {
      logger.error("Continente HTTP request failed", {
        event: "continente.http.failed",
        ...responseFields,
      });
      throw new Error(`Continente request failed with status ${response.status}.`);
    }
    let text = await response.text();
    logger.info("Continente JSON response received", {
      event: "continente.http.json.received",
      ...responseFields,
      responseChars: text.length,
    });
    return JSON.parse(text) as T;
  }

  #parseProductPage(html: string, offset: number, limit: number): ProductPage {
    let root = parse(html);
    let totalElement = root.querySelector("[data-gtm-results]")
      ?? root.querySelector("[data-total-count]");
    let total = Number(totalElement?.getAttribute("data-gtm-results")
      ?? totalElement?.getAttribute("data-total-count") ?? 0);
    let products: ProductSummary[] = [];
    let tiles = root.querySelectorAll("[data-product-tile-impression]");
    for (let [tileIndex, tile] of tiles.entries()) {
      let raw = tile.getAttribute("data-product-tile-impression");
      if (!raw) {
        logger.warn("Continente product tile has no impression payload", {
          event: "continente.product.tile.payload.missing",
          tileIndex,
          tileClass: tile.getAttribute("class") ?? "",
          impressionPresent: false,
          imageCandidates: this.#imageCandidates(tile),
        });
        continue;
      }
      let product: RawSearchProduct;
      try {
        product = JSON.parse(raw) as RawSearchProduct;
      } catch (error) {
        logger.warn("Continente product tile has invalid impression JSON", {
          event: "continente.product.tile.payload.invalid",
          error,
          tileIndex,
          tileClass: tile.getAttribute("class") ?? "",
          impressionPresent: true,
          impressionLength: raw.length,
          imageCandidates: this.#imageCandidates(tile),
        });
        continue;
      }
      let imageCandidates = this.#imageCandidates(tile);
      if (!product.id || !product.name || typeof product.price !== "number") {
        logger.warn("Continente product tile is missing required fields", {
          event: "continente.product.tile.fields.missing",
          tileIndex,
          tileClass: tile.getAttribute("class") ?? "",
          impressionPresent: true,
          impressionLength: raw.length,
          hasProductId: Boolean(product.id),
          hasProductName: Boolean(product.name),
          hasProductPrice: typeof product.price === "number",
          imageCandidates,
        });
        continue;
      }
      let unitPrice = parseUnitPrice(tile.querySelector(".pwc-tile--price-secondary")?.text ?? "");
      let imageUrl = this.#selectProductImage(imageCandidates, product.id);
      let productFields = {
        tileIndex,
        tileClass: tile.getAttribute("class") ?? "",
        impressionPresent: true,
        impressionLength: raw.length,
        productId: product.id,
        productName: product.name,
        productBrand: product.brand ?? "",
        productCategory: product.category ?? "",
        productVariant: product.variant ?? "",
        productPrice: product.price,
        imageUrl: imageUrl ?? "",
        imageCandidates,
      };
      logger.debug("Continente product tile parsed", {
        event: "continente.product.tile.parsed",
        ...productFields,
      });
      if (!imageUrl) {
        logger.warn("Continente product tile has no selected image", {
          event: "continente.product.tile.image.missing",
          ...productFields,
        });
      }
      products.push({
        id: product.id,
        name: product.name,
        brand: product.brand ?? "",
        price: { amount: product.price, currency: "EUR", formatted: formatEuros(product.price) },
        ...(unitPrice ? { unitPrice } : {}),
        category: product.category ?? "",
        ...(product.variant ? { variant: product.variant } : {}),
        ...(imageUrl ? { imageUrl } : {}),
      });
    }
    logger.info("Continente product page parsed", {
      event: "continente.product.page.parsed",
      offset,
      limit,
      reportedTotal: total,
      tileCount: tiles.length,
      parsedProductCount: products.length,
      productsWithImages: products.filter((product) => product.imageUrl).length,
    });
    return { products, total, offset, limit, hasMore: offset + products.length < total };
  }

  #imageCandidates(tile: HTMLElement): ContinenteImageCandidate[] {
    return [...tile.querySelectorAll("img"), ...tile.querySelectorAll("source")]
      .slice(0, 10)
      .map((element) => ({
        tag: element.tagName.toLowerCase(),
        ...(element.getAttribute("src") ? { src: element.getAttribute("src")! } : {}),
        ...(element.getAttribute("data-src")
          ? { dataSrc: element.getAttribute("data-src")! }
          : {}),
        ...(element.getAttribute("srcset") ? { srcset: element.getAttribute("srcset")! } : {}),
        ...(element.getAttribute("data-srcset")
          ? { dataSrcset: element.getAttribute("data-srcset")! }
          : {}),
        ...(element.getAttribute("data-lazy")
          ? { dataLazy: element.getAttribute("data-lazy")! }
          : {}),
        ...(element.getAttribute("data-original")
          ? { dataOriginal: element.getAttribute("data-original")! }
          : {}),
      }));
  }

  #selectProductImage(
    candidates: ContinenteImageCandidate[],
    productId: string,
  ): string | undefined {
    let rawUrls = candidates.flatMap((candidate) => [
      candidate.dataSrc,
      candidate.src,
      candidate.dataLazy,
      candidate.dataOriginal,
      ...[candidate.dataSrcset, candidate.srcset].flatMap((srcset) =>
        srcset?.split(",").map((entry) => entry.trim().split(/\s+/, 1)[0]) ?? []),
    ]).filter((value): value is string => Boolean(value));

    let urls: string[] = [];
    for (let value of rawUrls) {
      try {
        let url = new URL(value, BASE_URL);
        if ((url.protocol === "https:" || url.protocol === "http:") && !urls.includes(url.href)) {
          urls.push(url.href);
        }
      } catch {
        // Ignore malformed image candidates supplied by the storefront.
      }
    }

    let prefer = (predicate: (url: string) => boolean) => {
      let preferred = urls.filter(predicate);
      if (preferred.length > 0) urls = preferred;
    };
    prefer((url) => url.includes("/Sites-col-master-catalog/"));
    prefer((url) => url.includes(productId));
    prefer((url) => !url.includes("/badges/"));
    return urls[0];
  }
}
