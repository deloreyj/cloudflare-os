import {
  DurableObject,
  RpcStub as NativeRpcStub,
  RpcTarget,
  WorkerEntrypoint,
} from "cloudflare:workers";
import { skipRpcValidation, validateRpc } from "capnweb-validate";
import { createLogger } from "@gadgets/observability/logger";
import type {
  AccountDescription,
  ActionKind,
  ActionDescription,
  AppUiContext,
  ApprovalQueue,
  Gatekeeper,
  GatekeeperConnectCallback,
  GatekeeperConnectOptions,
  GatekeeperUiFrame,
  GatekeeperUser,
  GatekeeperUserVerifier,
  ResourceConfiguratorFrame,
  ResourceDescription,
  SupportedResource,
  VendorDescription,
} from "@gadgets/workshop-shared/gatekeeper";
import { PRODUCT_CATEGORIES } from "./categories.js";
import { ContinenteApi, type ProductRecord } from "./continente-api.js";
import {
  ContinenteUserAccount,
  type ContinenteConnectionStatus,
} from "./continente-account.js";
import type {
  CategoryBrowseOptions,
  ContinenteCatalog,
  ContinenteCart,
  ContinenteCartIssue,
  ContinenteCartItemInput,
  ContinenteCartLine,
  ContinenteCartSnapshot,
  ContinenteCartUpdate,
  ContinenteFlyer,
  ContinenteProduct,
  ContinenteStore,
  ContinenteStoreSelection,
  DietaryRequirement,
  NutritionInformation,
  ProductCategory,
  ProductDetails,
  ProductImage,
  ProductPage,
  ProductSearchOptions,
  ProductSort,
} from "./types.js";
import type { ContinenteCatalogConfiguratorRpc } from "./configurator/catalog-configurator-types.js";
import CATALOG_CONFIGURATOR_HTML from "./generated/catalog-configurator-ui.txt";
import ACCOUNT_APP_HTML from "./generated/account-app.txt";
import CART_CONFIGURATOR_HTML from "./generated/cart-configurator.txt";
import TYPES_CODE from "./types.txt";

const CONTINENTE_ICON = { url: "https://www.continente.pt/favicon.ico" };
type ContinenteLogFields = {
  vendorId: string;
  event: string;
};
const logger = createLogger<ContinenteLogFields>({
  component: "gatekeeper.continente",
  vendorId: "continente",
});
const CONTINENTE_RESOURCE: SupportedResource = {
  urlPattern: "https://www.continente.pt/",
  title: "Continente",
  description: "Read the complete public Continente catalog, stores, and current flyers.",
  icon: CONTINENTE_ICON,
};
const CONTINENTE_CART_RESOURCE: SupportedResource = {
  urlPattern: "https://www.continente.pt/checkout/carrinho/",
  title: "Continente Cart",
  description: "Read and add products to the connected Continente account's private cart.",
  icon: CONTINENTE_ICON,
};
const CONTINENTE_LOGIN_RELAY_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Sign in to Continente</title>
  <style>html,body,iframe{width:100%;height:100%;margin:0;border:0}body{background:#fff}p{display:none;padding:24px;font:16px system-ui;color:#9f1239}</style>
</head>
<body>
  <iframe title="Sign in to Continente"
    src="https://login.continente.pt/user-register?clientId=NLR6WHyO8Iba4eRS"></iframe>
  <p role="alert"></p>
  <script>
    const loginOrigin = "https://login.continente.pt";
    const loginFrame = document.querySelector("iframe");
    const error = document.querySelector("p");
    addEventListener("message", async event => {
      if (event.origin !== loginOrigin || event.source !== loginFrame.contentWindow) return;
      if (!event.data || event.data.type !== "success") return;
      if (typeof event.data.authorization_code !== "string" ||
          typeof event.data.code_verifier !== "string") return;
      try {
        const response = await fetch(location.href, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            authorizationCode: event.data.authorization_code,
            codeVerifier: event.data.code_verifier,
          }),
        });
        if (!response.ok) throw new Error(await response.text());
        close();
      } catch (caught) {
        loginFrame.style.display = "none";
        error.style.display = "block";
        error.textContent = caught instanceof Error ? caught.message : String(caught);
      }
    });
  </script>
</body>
</html>`;
const DEFAULT_PAGE_SIZE = 24;
const MAX_PAGE_SIZE = 50;
const MAX_STORE_RADIUS_KM = 100;
const PRODUCT_SORTS = new Set<ProductSort>([
  "relevance",
  "price-low-to-high",
  "price-high-to-low",
  "unit-price-low-to-high",
  "name-a-to-z",
  "name-z-to-a",
]);
const DIETARY_REQUIREMENTS = new Set<DietaryRequirement>([
  "vegan",
  "vegetarian",
  "gluten-free",
  "lactose-free",
  "sugar-free",
  "organic",
]);
const CATEGORY_IDS = new Set(PRODUCT_CATEGORIES.map((category) => category.id));

type ContinenteAccountProps = { accountId: string };

type PendingCartAction = {
  id: number;
  items: ContinenteCartItemInput[];
  store: ContinenteStoreSelection;
  lines: ContinenteCartLine[];
};

/** Starts a one-time Continente login relay for an existing Workshop account capability. */
export async function beginContinenteLogin(
  account: Pick<DurableObjectStub<ContinenteUserAccount>, "beginLogin">,
  accountId: string,
): Promise<{ url: string }> {
  let nonce = await account.beginLogin();
  let query = new URLSearchParams({ account: accountId, nonce });
  return { url: `/gatekeeper/continente/login?${query}` };
}

interface ContinenteVerifierApi extends GatekeeperUserVerifier {
  hasAccountAccess(accountFingerprint: string): Promise<boolean>;
}

function normalizePage(options: CategoryBrowseOptions | undefined): Required<CategoryBrowseOptions> {
  let limit = options?.limit ?? DEFAULT_PAGE_SIZE;
  let offset = options?.offset ?? 0;
  let sort = options?.sort ?? "relevance";
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    throw new RangeError(`limit must be an integer from 1 through ${MAX_PAGE_SIZE}.`);
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw new RangeError("offset must be a non-negative integer.");
  }
  if (!PRODUCT_SORTS.has(sort)) throw new TypeError(`Unsupported product sort: ${sort}`);
  return { limit, offset, sort };
}

type NormalizedProductSearchOptions = Required<Omit<ProductSearchOptions, "store">> & {
  store?: ContinenteStoreSelection;
};

function normalizeSearch(options: ProductSearchOptions | undefined): NormalizedProductSearchOptions {
  let page = normalizePage(options);
  let brand = options?.brand?.trim() ?? "";
  let minPrice = options?.minPrice ?? 0.01;
  let maxPrice = options?.maxPrice ?? Number.POSITIVE_INFINITY;
  let dietaryRequirements = [...new Set(options?.dietaryRequirements ?? [])];
  if (brand.length > 100) throw new RangeError("brand must be at most 100 characters.");
  if (!Number.isFinite(minPrice) || minPrice < 0) {
    throw new RangeError("minPrice must be a non-negative number.");
  }
  if (!(Number.isFinite(maxPrice) || maxPrice === Number.POSITIVE_INFINITY) || maxPrice < minPrice) {
    throw new RangeError("maxPrice must be a number greater than or equal to minPrice.");
  }
  for (let requirement of dietaryRequirements) {
    if (!DIETARY_REQUIREMENTS.has(requirement)) {
      throw new TypeError(`Unsupported dietary requirement: ${requirement}`);
    }
  }
  let store = options?.store;
  if (store) {
    if (!/^col-\d{1,10}-store$/.test(store.id)) {
      throw new TypeError("store.id must be a Continente store identifier returned by findStores().");
    }
    if (!store.name.trim() || store.name.length > 200) {
      throw new RangeError("store.name must contain from 1 through 200 characters.");
    }
    if (!store.city.trim() || store.city.length > 100) {
      throw new RangeError("store.city must contain from 1 through 100 characters.");
    }
    if (!/^\d{4}-\d{3}$/.test(store.postalCode)) {
      throw new TypeError("store.postalCode must be a Portuguese postal code.");
    }
    if (!Number.isFinite(store.latitude) || store.latitude < -90 || store.latitude > 90) {
      throw new RangeError("store.latitude must be from -90 through 90.");
    }
    if (!Number.isFinite(store.longitude) || store.longitude < -180 || store.longitude > 180) {
      throw new RangeError("store.longitude must be from -180 through 180.");
    }
  }
  return { ...page, brand, minPrice, maxPrice, dietaryRequirements, ...(store ? { store } : {}) };
}

/** Agent-facing read capability for one Continente product. */
@validateRpc()
export class ContinenteProductImpl extends RpcTarget implements ContinenteProduct {
  readonly #productId: string;
  readonly #api: ContinenteApi;
  readonly #approvalQueue: NativeRpcStub<ApprovalQueue>;
  #recordPromise?: Promise<ProductRecord>;

  /** Creates a product capability within the current gatekeeper session. */
  constructor(
    productId: string,
    api: ContinenteApi,
    approvalQueue: NativeRpcStub<ApprovalQueue>,
  ) {
    super();
    this.#productId = productId;
    this.#api = api;
    this.#approvalQueue = approvalQueue;
  }

  /** Gets current product details. */
  async getDetails(): Promise<ProductDetails> {
    let record = await this.#record();
    await this.#approvalQueue.authorizeObservation({
      title: "Read Continente product",
      description: "Read current product details, price, and availability.",
    });
    return record.details;
  }

  /** Gets the preferred product image as binary data. */
  async getImage(): Promise<ProductImage | null> {
    let image = await this.#api.getProductImage(await this.#record());
    await this.#approvalQueue.authorizeObservation({
      title: "Read Continente product image",
      description: "Read the preferred image for one product.",
    });
    return image;
  }

  /** Gets current product nutrition, or null when it is unavailable. */
  async getNutrition(): Promise<NutritionInformation | null> {
    let nutrition = await this.#api.getNutrition(await this.#record());
    await this.#approvalQueue.authorizeObservation({
      title: "Read Continente nutrition",
      description: "Read ingredients, allergens, and nutritional values for one product.",
    });
    return nutrition;
  }

  [Symbol.dispose](): void {
    this.#approvalQueue[Symbol.dispose]?.();
  }

  #record(): Promise<ProductRecord> {
    return this.#recordPromise ??= this.#api.getProduct(this.#productId);
  }
}

/** Agent-facing read session for Continente's public catalog. */
@validateRpc()
export class ContinenteSessionImpl extends RpcTarget implements ContinenteCatalog {
  readonly #api: ContinenteApi;
  readonly #approvalQueue: NativeRpcStub<ApprovalQueue>;

  /** Creates a catalog session with its own observation capability. */
  constructor(api: ContinenteApi, approvalQueue: NativeRpcStub<ApprovalQueue>) {
    super();
    this.#api = api;
    this.#approvalQueue = approvalQueue;
  }

  /** Searches products and returns one bounded page. */
  async searchProducts(query: string, options?: ProductSearchOptions): Promise<ProductPage> {
    let normalizedQuery = query.trim();
    if (!normalizedQuery || normalizedQuery.length > 200) {
      throw new RangeError("query must contain from 1 through 200 characters.");
    }
    let result = await this.#api.searchProducts(normalizedQuery, normalizeSearch(options));
    await this.#approvalQueue.authorizeObservation({
      title: "Search Continente products",
      description: `Read ${result.products.length} matching product summaries.`,
    });
    return result;
  }

  /** Lists top-level categories or the direct children of one category. */
  async listCategories(parentId?: string): Promise<ProductCategory[]> {
    if (parentId !== undefined && !CATEGORY_IDS.has(parentId)) {
      throw new Error(`Unknown Continente category: ${parentId}`);
    }
    let categories = PRODUCT_CATEGORIES.filter((category) => category.parentId === parentId);
    await this.#approvalQueue.authorizeObservation({
      title: "List Continente categories",
      description: `Read ${categories.length} product categories.`,
    });
    return categories;
  }

  /** Browses one known category and returns one bounded page. */
  async browseCategory(
    categoryId: string,
    options?: CategoryBrowseOptions,
  ): Promise<ProductPage> {
    if (!CATEGORY_IDS.has(categoryId)) throw new Error(`Unknown Continente category: ${categoryId}`);
    let result = await this.#api.browseCategory(categoryId, normalizePage(options));
    await this.#approvalQueue.authorizeObservation({
      title: "Browse Continente category",
      description: `Read ${result.products.length} product summaries from one category.`,
    });
    return result;
  }

  /** Creates a capability for one numeric Continente product ID. */
  async getProduct(productId: string): Promise<ContinenteProduct> {
    if (!/^\d{1,20}$/.test(productId)) throw new TypeError("productId must contain only digits.");
    return new ContinenteProductImpl(productId, this.#api, this.#approvalQueue.dup());
  }

  /** Finds stores near a validated coordinate. */
  async findStores(
    latitude: number,
    longitude: number,
    radiusKm = 10,
  ): Promise<ContinenteStore[]> {
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
      throw new RangeError("latitude must be from -90 through 90.");
    }
    if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      throw new RangeError("longitude must be from -180 through 180.");
    }
    if (!Number.isFinite(radiusKm) || radiusKm <= 0 || radiusKm > MAX_STORE_RADIUS_KM) {
      throw new RangeError(`radiusKm must be greater than zero and at most ${MAX_STORE_RADIUS_KM}.`);
    }
    let stores = await this.#api.findStores(latitude, longitude, radiusKm);
    await this.#approvalQueue.authorizeObservation({
      title: "Find Continente stores",
      description: `Read ${stores.length} nearby store summaries.`,
    });
    return stores;
  }

  /** Lists current Continente flyers. */
  async listFlyers(): Promise<ContinenteFlyer[]> {
    let flyers = await this.#api.listFlyers();
    await this.#approvalQueue.authorizeObservation({
      title: "List Continente flyers",
      description: `Read ${flyers.length} currently published flyers.`,
    });
    return flyers;
  }

  [Symbol.dispose](): void {
    this.#approvalQueue[Symbol.dispose]?.();
  }
}

/** Agent-facing session for one authenticated Continente cart. */
@validateRpc()
export class ContinenteCartSessionImpl extends RpcTarget implements ContinenteCart {
  readonly #gatekeeper: ContinenteCartGatekeeper;
  readonly #approvalQueue: NativeRpcStub<ApprovalQueue>;

  /** Creates a cart session with observation and action capabilities. */
  constructor(
    gatekeeper: ContinenteCartGatekeeper,
    approvalQueue: NativeRpcStub<ApprovalQueue>,
  ) {
    super();
    this.#gatekeeper = gatekeeper;
    this.#approvalQueue = approvalQueue;
  }

  /** Reads the current cart with pending additions overlaid. */
  async getSnapshot(): Promise<ContinenteCartSnapshot> {
    let snapshot = await this.#gatekeeper.readCartWithPending();
    await this.#approvalQueue.authorizeObservation({
      title: "Read Continente cart",
      description: `Read ${snapshot.items.length} private cart lines and the current subtotal.`,
    });
    return snapshot;
  }

  /** Validates and stages a batch of cart additions. */
  async addItems(
    items: ContinenteCartItemInput[],
    store: ContinenteStoreSelection,
  ): Promise<ContinenteCartUpdate> {
    return this.#gatekeeper.stageAddItems(this.#approvalQueue, items, store);
  }

  [Symbol.dispose](): void {
    this.#approvalQueue[Symbol.dispose]?.();
  }
}

/** Private authenticated cart facet with durable approval simulation. */
@validateRpc()
export class ContinenteCartGatekeeper
  extends DurableObject<Cloudflare.Env, ContinenteAccountProps>
  implements Gatekeeper<ContinenteCart>
{
  #account(): DurableObjectStub<ContinenteUserAccount> {
    let id = this.ctx.exports.ContinenteUserAccount.idFromName(this.ctx.props.accountId);
    return this.ctx.exports.ContinenteUserAccount.get(id);
  }

  /** Describes the private cart binding. */
  async describe(): Promise<ResourceDescription> {
    return {
      url: CONTINENTE_CART_RESOURCE.urlPattern,
      title: "Continente Cart",
      snippet: "Private cart for the connected Continente account.",
      suggestedBindingName: "CONTINENTE_CART",
      tsType: "ContinenteCart",
    };
  }

  /** Returns the complete Continente agent-facing declarations. */
  async getTypeScriptTypes(): Promise<string> {
    return TYPES_CODE;
  }

  /** Advertises the stable cart-add action kind. */
  async getAutoApprovableActions(): Promise<ActionKind[]> {
    return [{ tag: "continente.cart.add-items", label: "Add products to Continente cart" }];
  }

  /** Opens an authenticated cart session. */
  async startSession(approvalQueue: NativeRpcStub<ApprovalQueue>): Promise<ContinenteCart> {
    if (!(await this.#account().getStatus()).connected) {
      throw new Error("Connect a Continente account before using the cart.");
    }
    return new ContinenteCartSessionImpl(this, approvalQueue.dup());
  }

  /** Applies one approved batch to the real Continente cart. */
  async applyAction(actionId: number): Promise<void> {
    let action = this.#pending(actionId);
    await this.#account().addCartItems(action.items, action.store);
    this.ctx.storage.kv.delete(`pending:${actionId}`);
  }

  /** Removes one rejected simulated batch. */
  async rejectAction(actionId: number): Promise<void> {
    this.#pending(actionId);
    this.ctx.storage.kv.delete(`pending:${actionId}`);
  }

  /** Reports that an applied upstream cart addition cannot be reverted safely. */
  revertAction(
    _actionId: number,
  ): Promise<void | { message?: string; canRetry?: boolean; restart?: boolean }> {
    throw new Error("Continente cart additions cannot be reverted automatically.");
  }

  /** Allows only collaborators authenticated to the same upstream Continente account. */
  async addObserver(_id: string, verifier: Fetcher<GatekeeperUserVerifier>): Promise<void> {
    let accountFingerprint = await this.#account().getAccountFingerprint();
    if (!accountFingerprint) throw new Error("The Continente cart owner is not authenticated.");
    let authorized = await (verifier as Fetcher<ContinenteVerifierApi>)
      .hasAccountAccess(accountFingerprint);
    if (!authorized) {
      throw new Error("This collaborator is not connected to the same Continente account.");
    }
  }

  /** Removes a collaborator; the single-account ACL is rechecked on every open. */
  async removeObserver(_id: string): Promise<void> {}

  /** Reads the real cart and overlays every pending addition. */
  async readCartWithPending(): Promise<ContinenteCartSnapshot> {
    let snapshot: ContinenteCartSnapshot = await this.#account().getCartSnapshot();
    for (let action of this.#pendingActions()) snapshot = overlayCart(snapshot, action.lines, action.store);
    return snapshot;
  }

  /** Validates, simulates, and submits a batch for approval. */
  async stageAddItems(
    approvalQueue: NativeRpcStub<ApprovalQueue>,
    items: ContinenteCartItemInput[],
    store: ContinenteStoreSelection,
  ): Promise<ContinenteCartUpdate> {
    validateStoreSelection(store);
    if (!Array.isArray(items) || items.length < 1 || items.length > 50) {
      throw new RangeError("items must contain from 1 through 50 products.");
    }
    let normalized: ContinenteCartItemInput[] = [];
    let lines: ContinenteCartLine[] = [];
    let issues: ContinenteCartIssue[] = [];
    let api = new ContinenteApi();
    for (let item of items) {
      if (!/^\d{1,20}$/.test(item.productId)) {
        throw new TypeError("Each productId must contain only digits.");
      }
      if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99) {
        throw new RangeError("Each quantity must be an integer from 1 through 99.");
      }
      let record: ProductRecord;
      try {
        record = await api.getProduct(item.productId);
      } catch {
        issues.push({ productId: item.productId, requestedQuantity: item.quantity, reason: "not-found" });
        continue;
      }
      if (!record.details.available || !record.details.availableOnline) {
        issues.push({ productId: item.productId, requestedQuantity: item.quantity, reason: "unavailable" });
        continue;
      }
      let acceptedQuantity = Math.min(item.quantity, record.details.maximumOrderQuantity ?? 99);
      if (acceptedQuantity !== item.quantity) {
        issues.push({
          productId: item.productId,
          requestedQuantity: item.quantity,
          acceptedQuantity,
          reason: "quantity-adjusted",
        });
      }
      normalized.push({ productId: item.productId, quantity: acceptedQuantity });
      lines.push({
        productId: item.productId,
        name: record.details.name,
        quantity: acceptedQuantity,
        unitPrice: record.details.price,
        lineTotal: euroPrice(record.details.price.amount * acceptedQuantity),
      });
    }

    if (normalized.length > 0) {
      let id = this.#nextActionId();
      let action: PendingCartAction = { id, items: normalized, store, lines };
      this.ctx.storage.kv.put(`pending:${id}`, action);
      let description: ActionDescription = {
        title: `Add ${normalized.length} product${normalized.length === 1 ? "" : "s"} to Continente cart`,
        description: lines.map((line) => `- ${line.quantity} × ${line.name}`).join("\n"),
        implementsRevert: false,
        autoApprovable: true,
        actionKind: { tag: "continente.cart.add-items", label: "Add products to Continente cart" },
      };
      try {
        await approvalQueue.submitAction(id, description);
      } catch (error) {
        this.ctx.storage.kv.delete(`pending:${id}`);
        throw error;
      }
    }
    let cart = await this.readCartWithPending();
    return { cart, issues };
  }

  #nextActionId(): number {
    let id = (this.ctx.storage.kv.get<number>("nextActionId") ?? 0) + 1;
    this.ctx.storage.kv.put("nextActionId", id);
    return id;
  }

  #pending(actionId: number): PendingCartAction {
    let action = this.ctx.storage.kv.get<PendingCartAction>(`pending:${actionId}`);
    if (!action) throw new Error(`No pending Continente cart action exists with id ${actionId}.`);
    return action;
  }

  #pendingActions(): PendingCartAction[] {
    return Array.from(
      this.ctx.storage.kv.list<PendingCartAction>({ prefix: "pending:" }),
      ([, action]) => action,
    )
      .toSorted((left, right) => left.id - right.id);
  }
}

function euroPrice(amount: number): ProductDetails["price"] {
  return {
    amount,
    currency: "EUR",
    formatted: new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" }).format(amount),
  };
}

function overlayCart(
  snapshot: ContinenteCartSnapshot,
  additions: ContinenteCartLine[],
  store: ContinenteStoreSelection,
): ContinenteCartSnapshot {
  let items = snapshot.items.map((item) => ({ ...item }));
  for (let addition of additions) {
    let existing = items.find((item) => item.productId === addition.productId);
    if (existing) {
      existing.quantity += addition.quantity;
      existing.lineTotal = euroPrice(existing.unitPrice.amount * existing.quantity);
    } else {
      items.push({ ...addition });
    }
  }
  return {
    items,
    subtotal: euroPrice(items.reduce((sum, item) => sum + item.lineTotal.amount, 0)),
    store,
    checkoutUrl: snapshot.checkoutUrl,
  };
}

function validateStoreSelection(store: ContinenteStoreSelection): void {
  if (!/^col-\d{1,10}-store$/.test(store.id)) {
    throw new TypeError("store.id must be a Continente store identifier returned by findStores().");
  }
  if (!store.name.trim() || !store.city.trim() || !/^\d{4}-\d{3}$/.test(store.postalCode)) {
    throw new TypeError("store must include a valid name, city, and Portuguese postal code.");
  }
  if (!Number.isFinite(store.latitude) || store.latitude < -90 || store.latitude > 90
    || !Number.isFinite(store.longitude) || store.longitude < -180 || store.longitude > 180) {
    throw new RangeError("store coordinates are invalid.");
  }
}

/** Catalog facet used by both the ambient singleton and explicit gadget connections. */
@validateRpc()
export class ContinenteGatekeeper
  extends DurableObject<Cloudflare.Env, ContinenteAccountProps>
  implements Gatekeeper<ContinenteCatalog>
{
  /** Describes the ambient Continente catalog binding. */
  async describe(): Promise<ResourceDescription> {
    return {
      url: "https://www.continente.pt/",
      title: "Continente",
      snippet: "Public products, prices, nutrition, stores, and flyers.",
      suggestedBindingName: "CONTINENTE",
      tsType: "ContinenteCatalog",
    };
  }

  /** Returns the complete agent-facing Continente declarations. */
  async getTypeScriptTypes(): Promise<string> {
    return TYPES_CODE;
  }

  /** Reports that this read-only gatekeeper has no actions. */
  async getAutoApprovableActions(): Promise<ActionKind[]> {
    return [];
  }

  /** Opens a read-only catalog session. */
  async startSession(approvalQueue: NativeRpcStub<ApprovalQueue>): Promise<ContinenteCatalog> {
    return new ContinenteSessionImpl(new ContinenteApi(), approvalQueue.dup());
  }

  /** Accepts collaborators because every exposed value is public. */
  async addObserver(_id: string, _user: Fetcher<GatekeeperUserVerifier>): Promise<void> {}

  /** Removes a collaborator; no observer state is retained. */
  async removeObserver(_id: string): Promise<void> {}

  /** Rejects action application because the catalog is read-only. */
  async applyAction(_action: number): Promise<void> {
    throw new Error("Continente is read-only and implements no actions.");
  }

  /** Rejects action rejection because the catalog submits no actions. */
  async rejectAction(_action: number): Promise<void> {
    throw new Error("Continente is read-only and implements no actions.");
  }

  /** Rejects action reversion because the catalog submits no actions. */
  async revertAction(
    _action: number,
  ): Promise<void | { message?: string; canRetry?: boolean; restart?: boolean }> {
    throw new Error("Continente is read-only and implements no actions.");
  }
}

/** Auto-provisioned account capability for the public Continente catalog. */
@validateRpc()
export class ContinenteAccount
  extends WorkerEntrypoint<Cloudflare.Env, ContinenteAccountProps>
  implements GatekeeperUser
{
  #userAccount(): DurableObjectStub<ContinenteUserAccount> {
    let id = this.ctx.exports.ContinenteUserAccount.idFromName(this.ctx.props.accountId);
    return this.ctx.exports.ContinenteUserAccount.get(id);
  }

  /** Describes the ambient catalog supplied by this account. */
  async describe(): Promise<AccountDescription> {
    return {
      displayName: "Continente",
      avatar: CONTINENTE_ICON,
      singleton: { tsType: "ContinenteCatalog" },
    };
  }

  /** Returns the account-imbued catalog facet class. */
  async getSingletonGatekeeperClass(): Promise<DurableObjectClass<Gatekeeper<ContinenteCatalog>>> {
    return this.ctx.exports.ContinenteGatekeeper({ props: this.ctx.props });
  }

  /** Returns the whole public catalog as a connectable resource. */
  async getSupportedResources(): Promise<SupportedResource[]> {
    return [CONTINENTE_RESOURCE, CONTINENTE_CART_RESOURCE];
  }

  /** Returns the catalog facet for the canonical Continente resource URL. */
  async getGatekeeperClassFor(url: string): Promise<{
    class: DurableObjectClass<Gatekeeper<ContinenteCatalog | ContinenteCart>>;
    resource: SupportedResource;
  }> {
    if (url === CONTINENTE_RESOURCE.urlPattern) {
      return {
        class: this.ctx.exports.ContinenteGatekeeper({ props: this.ctx.props }),
        resource: CONTINENTE_RESOURCE,
      };
    }
    if (url === CONTINENTE_CART_RESOURCE.urlPattern) {
      return {
        class: this.ctx.exports.ContinenteCartGatekeeper({ props: this.ctx.props }),
        resource: CONTINENTE_CART_RESOURCE,
      };
    }
    throw new Error("Unsupported Continente resource URL.");
  }

  /** Opens the account connection management UI. */
  async startAppUi(_context: AppUiContext): Promise<GatekeeperUiFrame> {
    return {
      iframeHtml: ACCOUNT_APP_HTML,
      ui: new NativeRpcStub(
        new ContinenteAccountManagementUI(this.#userAccount(), this.ctx.props.accountId),
      ),
    };
  }

  /** Opens the confirmation UI for a whole-catalog connection. */
  async startResourceConfigurator(resourceUrlPattern: string): Promise<ResourceConfiguratorFrame> {
    if (resourceUrlPattern !== CONTINENTE_RESOURCE.urlPattern
      && resourceUrlPattern !== CONTINENTE_CART_RESOURCE.urlPattern) {
      throw new Error("Unsupported Continente resource type.");
    }
    return {
      iframeHtml: resourceUrlPattern === CONTINENTE_CART_RESOURCE.urlPattern
        ? CART_CONFIGURATOR_HTML
        : CATALOG_CONFIGURATOR_HTML,
      ui: resourceUrlPattern === CONTINENTE_CART_RESOURCE.urlPattern
        ? new NativeRpcStub(
          new ContinenteCartConfiguratorUI(this.#userAccount(), this.ctx.props.accountId),
        )
        : new NativeRpcStub(new ContinenteCatalogConfiguratorUI(resourceUrlPattern)),
    };
  }

  /** Confirms that no grantable resource scopes are required. */
  async ensureResources(_resourceUrlPatterns: string[]): Promise<{ url?: string }> {
    return {};
  }

  /** Revokes the private storefront session while retaining public catalogue access. */
  async revoke(): Promise<void> {
    await this.#userAccount().disconnect();
  }

  /** Re-authenticates the private storefront session attached to this account capability. */
  async reconnect(): Promise<{ url: string }> {
    return beginContinenteLogin(this.#userAccount(), this.ctx.props.accountId);
  }

  /** Continente's storefront login completes inside the gatekeeper; nothing is staged here. */
  async commitReconnect(_stageId: string): Promise<void> {
    throw new Error("Continente has no staged reconnect flow.");
  }

  /** Returns no authentication identity. */
  async getAuthenticatedEmail(): Promise<string | null> {
    return null;
  }

  /** Mints the trivial verifier used for the public-data observer policy. */
  @skipRpcValidation()
  async getVerifier(): Promise<Fetcher<GatekeeperUserVerifier>> {
    return this.ctx.exports.ContinenteVerifier({ props: this.ctx.props });
  }
}

/** Verifier that can prove access to the same authenticated Continente account. */
@validateRpc()
export class ContinenteVerifier extends WorkerEntrypoint<Cloudflare.Env, ContinenteAccountProps>
  implements ContinenteVerifierApi
{
  /** Compares an opaque upstream-account fingerprint without revealing account details. */
  async hasAccountAccess(accountFingerprint: string): Promise<boolean> {
    let id = this.ctx.exports.ContinenteUserAccount.idFromName(this.ctx.props.accountId);
    let ownFingerprint = await this.ctx.exports.ContinenteUserAccount.get(id).getAccountFingerprint();
    return ownFingerprint !== null && ownFingerprint === accountFingerprint;
  }
}

/** Narrow capability exposed only to the Continente account management frame. */
@validateRpc()
class ContinenteAccountManagementUI extends RpcTarget {
  readonly #account: DurableObjectStub<ContinenteUserAccount>;
  readonly #accountId: string;

  constructor(account: DurableObjectStub<ContinenteUserAccount>, accountId: string) {
    super();
    this.#account = account;
    this.#accountId = accountId;
  }

  /** Reads connection status without exposing stored session material. */
  async status(): Promise<ContinenteConnectionStatus> {
    return this.#account.getStatus();
  }

  /** Starts a server-validated login relay for this account. */
  async beginLogin(): Promise<{ url: string }> {
    return beginContinenteLogin(this.#account, this.#accountId);
  }

  /** Disconnects the private Continente storefront session. */
  async disconnect(): Promise<void> {
    await this.#account.disconnect();
  }
}

/** Cart configurator capability combining login with one fixed resource selection. */
@validateRpc()
class ContinenteCartConfiguratorUI extends RpcTarget {
  readonly #account: DurableObjectStub<ContinenteUserAccount>;
  readonly #accountId: string;

  constructor(account: DurableObjectStub<ContinenteUserAccount>, accountId: string) {
    super();
    this.#account = account;
    this.#accountId = accountId;
  }

  /** Reads connection status without exposing stored session material. */
  async status(): Promise<ContinenteConnectionStatus> {
    return this.#account.getStatus();
  }

  /** Starts a server-validated login relay for this account. */
  async beginLogin(): Promise<{ url: string }> {
    return beginContinenteLogin(this.#account, this.#accountId);
  }

  /** Disconnects the private Continente storefront session. */
  async disconnect(): Promise<void> {
    await this.#account.disconnect();
  }

  /** Returns the canonical private cart URL. */
  async resourceUrl(): Promise<string> {
    return CONTINENTE_CART_RESOURCE.urlPattern;
  }
}

@validateRpc()
class ContinenteCatalogConfiguratorUI extends RpcTarget
  implements ContinenteCatalogConfiguratorRpc
{
  readonly #resourceUrl: string;

  constructor(resourceUrl = CONTINENTE_RESOURCE.urlPattern) {
    super();
    this.#resourceUrl = resourceUrl;
  }

  /** Returns the canonical URL selected by the no-input configurator. */
  async resourceUrl(): Promise<string> {
    return this.#resourceUrl;
  }
}

/** Top-level Continente vendor exposed to the Workshop. */
@validateRpc()
export class GatekeeperVendor extends WorkerEntrypoint<Cloudflare.Env> {
  /** Hosts the top-level Continente login relay used by sandboxed account UIs. */
  async fetch(request: Request): Promise<Response> {
    let url = new URL(request.url);
    if (url.pathname !== "/gatekeeper/continente/login") {
      return new Response("Not Found", { status: 404 });
    }
    let accountId = url.searchParams.get("account") ?? "";
    let nonce = url.searchParams.get("nonce") ?? "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      .test(accountId) || !/^[0-9a-f-]{36}$/i.test(nonce)) {
      return new Response("Invalid Continente login.", { status: 400 });
    }
    let id = this.ctx.exports.ContinenteUserAccount.idFromName(accountId);
    let account = this.ctx.exports.ContinenteUserAccount.get(id);
    if (request.method === "POST") {
      let text = await request.text();
      if (text.length > 8_192) return new Response("Invalid login result.", { status: 400 });
      let result: { authorizationCode?: unknown; codeVerifier?: unknown };
      try {
        result = JSON.parse(text) as typeof result;
      } catch {
        return new Response("Invalid login result.", { status: 400 });
      }
      if (typeof result.authorizationCode !== "string"
        || typeof result.codeVerifier !== "string") {
        return new Response("Invalid login result.", { status: 400 });
      }
      try {
        await account.acceptLogin(nonce, result.authorizationCode, result.codeVerifier);
        return new Response(null, { status: 204 });
      } catch (caught) {
        logger.error("Continente login exchange failed", {
          event: "login.exchange.failed",
          error: caught,
        });
        let message = caught instanceof Error ? caught.message : "Continente login failed.";
        return new Response(message, { status: 400 });
      }
    }
    if (request.method !== "GET" || !(await account.hasPendingLogin(nonce))) {
      return new Response("This Continente login has expired.", { status: 400 });
    }
    return new Response(CONTINENTE_LOGIN_RELAY_HTML, {
      headers: {
        "Cache-Control": "no-store",
        "Content-Security-Policy":
          "default-src 'none'; connect-src 'self'; frame-src https://login.continente.pt; " +
          "script-src 'unsafe-inline'; style-src 'unsafe-inline'",
        "Content-Type": "text/html; charset=utf-8",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  /** Describes the optional auto-provisioned Continente connector. */
  async describe(): Promise<VendorDescription> {
    return {
      displayName: "Continente",
      url: "https://www.continente.pt/",
      logo: CONTINENTE_ICON,
      color: "#e30613",
      tagline: "Search groceries, compare prices, and find nearby stores",
      description:
        "Search Continente's public product catalogue, inspect prices and nutrition, browse " +
        "categories, find stores, and view current flyers.",
      autoProvisionsAccount: true,
      providesAuth: false,
    };
  }

  /** Mints a new stateless Continente account capability. */
  @skipRpcValidation()
  async createAccount(): Promise<Fetcher<GatekeeperUser>> {
    return this.ctx.exports.ContinenteAccount({
      props: { accountId: crypto.randomUUID() },
    });
  }

  /** Rejects interactive connection because Continente needs no credentials. */
  async connectAccount(
    _callback: Fetcher<GatekeeperConnectCallback>,
    _options?: GatekeeperConnectOptions,
  ): Promise<{ url: string }> {
    throw new Error("Continente is auto-provisioned and has no connect flow.");
  }

  /** Advertises the whole catalog in resource connection pickers. */
  async getSupportedResources(_options?: { userId?: string }): Promise<SupportedResource[]> {
    return [CONTINENTE_RESOURCE, CONTINENTE_CART_RESOURCE];
  }

  /** Returns the complete agent-facing Continente declarations. */
  async getTypeScriptTypes(): Promise<string> {
    return TYPES_CODE;
  }
}
