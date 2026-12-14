import {
  DurableObject,
  RpcStub,
  RpcTarget,
  WorkerEntrypoint,
} from "cloudflare:workers";
import { validateRpc, skipRpcValidation } from "capnweb-validate";
import { createLogger } from "@gadgets/observability/logger";
import type {
  AccountDescription,
  ActionKind,
  ApprovalQueue,
  Gatekeeper,
  GatekeeperConnectCallback,
  GatekeeperConnectOptions,
  GatekeeperUser,
  GatekeeperUserVerifier,
  ResourceConfiguratorFrame,
  ResourceDescription,
  SupportedResource,
  VendorDescription,
} from "@gadgets/workshop-shared/gatekeeper";
import type {
  PreparedMeal,
  PreparedMenu,
  PreparedMealCartItem,
  PreparedMealCartResult,
  RevolutionFoodConnector,
  DeliveryOptions,
  DeliverySelection,
} from "./types";
import { fetchMenu, groupCartItems, ORIGIN } from "./revolution-api";
import { deliveryOptions, normalizePostalCode, populateCart } from "./delivery";
import TYPES from "./types.txt";
import CONFIGURATOR from "./generated/menu-configurator-ui.txt";

const RESOURCE: SupportedResource = {
  urlPattern: `${ORIGIN}/`,
  title: "Revolution Food",
  description: "Menu atual e carrinho de refeições preparadas.",
};
const logger = createLogger<{
  event: string;
  error?: unknown;
  vendorId: string;
}>({ component: "gatekeeper.revolution-food", vendorId: "revolution-food" });
const TTL = 3 * 60 * 60 * 1000;
const MAX_STALE = 24 * 60 * 60 * 1000;

/** Shared public menu cache. Individual records stay below the storage value limit. */
export class RevolutionMenuCache extends DurableObject<Cloudflare.Env> {
  #refreshing?: Promise<PreparedMenu>;
  async getMenu(refresh = false): Promise<PreparedMenu> {
    const metadata = this.ctx.storage.kv.get<{
      ids: string[];
      fetchedAt: number;
    }>("menu");
    const cached = metadata && {
      available: true,
      meals: metadata.ids.flatMap((id) => {
        const meal = this.ctx.storage.kv.get<PreparedMeal>(`meal:${id}`);
        return meal ? [meal] : [];
      }),
      fetchedAt: metadata.fetchedAt,
    };
    if (!refresh && cached && Date.now() - cached.fetchedAt < TTL)
      return cached;
    if (!refresh && cached && Date.now() - cached.fetchedAt < MAX_STALE) {
      this.ctx.waitUntil(
        this.#refresh().catch((error) =>
          logger.warn("menu refresh failed", {
            event: "menu.refresh.failed",
            error,
          }),
        ),
      );
      return cached;
    }
    try {
      return await this.#refresh();
    } catch (error) {
      logger.warn("menu unavailable", { event: "menu.fetch.failed", error });
      if (cached && Date.now() - cached.fetchedAt < MAX_STALE)
        return {
          ...cached,
          message:
            "Não foi possível atualizar o menu. A mostrar a última versão.",
        };
      return {
        available: false,
        meals: [],
        message: "Não foi possível carregar o menu da Revolution Food.",
      };
    }
  }
  #refresh(): Promise<PreparedMenu> {
    if (this.#refreshing) return this.#refreshing;
    this.#refreshing = (async () => {
      const meals = await fetchMenu();
      const fetchedAt = Date.now();
      this.ctx.storage.transactionSync(() => {
        const previous = this.ctx.storage.kv.get<{ ids: string[] }>("menu");
        for (const id of previous?.ids ?? [])
          this.ctx.storage.kv.delete(`meal:${id}`);
        for (const meal of meals)
          this.ctx.storage.kv.put(`meal:${meal.externalId}`, meal);
        this.ctx.storage.kv.put("menu", {
          ids: meals.map((m) => m.externalId),
          fetchedAt,
        });
      });
      return { available: true, meals, fetchedAt };
    })().finally(() => {
      this.#refreshing = undefined;
    });
    return this.#refreshing;
  }
}

@validateRpc()
class RevolutionSession extends RpcTarget implements RevolutionFoodConnector {
  #cache: DurableObjectStub<RevolutionMenuCache>;
  #queue: RpcStub<ApprovalQueue>;
  #owner: RevolutionGatekeeper;
  constructor(
    cache: DurableObjectStub<RevolutionMenuCache>,
    queue: RpcStub<ApprovalQueue>,
    owner: RevolutionGatekeeper,
  ) {
    super();
    this.#cache = cache;
    this.#queue = queue;
    this.#owner = owner;
  }
  [Symbol.dispose]() {
    this.#queue[Symbol.dispose]();
  }
  async getCurrentMenu(refresh = false): Promise<PreparedMenu> {
    await this.#queue.authorizeObservation({
      title: "Read Revolution Food menu",
      description: "Read the current public meals and options.",
    });
    return this.#cache.getMenu(refresh);
  }
  async getMeal(id: string): Promise<PreparedMeal> {
    if (!/^\d+$/.test(id)) throw new Error("Produto inválido.");
    const menu = await this.getCurrentMenu();
    const meal = menu.meals.find((m) => m.externalId === id);
    if (!meal) throw new Error("Refeição indisponível.");
    return meal;
  }
  async getDeliveryOptions(postalCode: string): Promise<DeliveryOptions> {
    await this.#queue.authorizeObservation({
      title: "Read Revolution delivery windows",
      description:
        "Check upcoming delivery availability for the supplied postcode.",
    });
    return deliveryOptions(postalCode);
  }
  async createCart(
    items: PreparedMealCartItem[],
    delivery: DeliverySelection,
  ): Promise<PreparedMealCartResult> {
    await this.#queue.authorizeObservation({
      title: "Validate Revolution cart",
      description: "Check the selected meals and delivery availability.",
    });
    return this.#owner.stageCart(items, delivery, this.#queue);
  }
  async getCart(id: string): Promise<PreparedMealCartResult> {
    await this.#queue.authorizeObservation({
      title: "Read Revolution cart progress",
      description: "Read this connection's prepared cart and delivery.",
    });
    return this.#owner.readCart(id);
  }
}

type CartRecord = {
  id: string;
  actionId: number;
  createdAt: number;
  status: PreparedMealCartResult["status"];
  items: PreparedMealCartItem[];
  delivery: DeliverySelection;
  token?: string;
  checkoutUrl?: string;
  message?: string;
};
const CART_ACTION = {
  tag: "revolution.cart.prepare",
  label: "Prepare Revolution Food carts",
};
const CART_TTL = 6 * 60 * 60 * 1000;
/** Explicit per-gadget access to the public prepared-food provider. */
@validateRpc()
export class RevolutionGatekeeper
  extends DurableObject<Cloudflare.Env>
  implements Gatekeeper<RevolutionFoodConnector>
{
  #building = new Map<string, Promise<void>>();
  async describe(): Promise<ResourceDescription> {
    return {
      url: RESOURCE.urlPattern,
      title: RESOURCE.title,
      snippet: RESOURCE.description,
      suggestedBindingName: "REVOLUTION_FOOD",
      tsType: "RevolutionFoodConnector",
    };
  }
  async getTypeScriptTypes(): Promise<string> {
    return TYPES;
  }
  async getAutoApprovableActions(): Promise<ActionKind[]> {
    return [CART_ACTION];
  }
  async startSession(
    queue: RpcStub<ApprovalQueue>,
  ): Promise<RevolutionFoodConnector> {
    const cache = this.ctx.exports.RevolutionMenuCache.get(
      this.ctx.exports.RevolutionMenuCache.idFromName("current-menu"),
    );
    return new RevolutionSession(cache, queue.dup(), this);
  }
  async addObserver(
    _id: string,
    _verifier: Fetcher<GatekeeperUserVerifier>,
  ): Promise<void> {}
  async removeObserver(_id: string): Promise<void> {}
  async stageCart(
    items: PreparedMealCartItem[],
    delivery: DeliverySelection,
    queue: RpcStub<ApprovalQueue>,
  ): Promise<PreparedMealCartResult> {
    const postalCode = normalizePostalCode(delivery.postalCode);
    const city = delivery.city?.trim();
    if (!city || city.length > 100)
      throw new Error("Introduza a localidade de entrega.");
    const meals = await fetchMenu(false);
    groupCartItems(items, meals);
    const options = await deliveryOptions(postalCode);
    const window = options.windows.find(
      (w) => w.externalId === delivery.windowId,
    );
    if (!window) throw new Error("Escolha uma entrega disponível.");
    const actionId =
      (this.ctx.storage.kv.get<number>("nextCartAction") ?? 0) + 1;
    this.ctx.storage.kv.put("nextCartAction", actionId);
    const record: CartRecord = {
      id: crypto.randomUUID(),
      actionId,
      createdAt: Date.now(),
      status: "pending",
      items,
      delivery: { postalCode, city, windowId: window.externalId },
    };
    this.ctx.storage.kv.put(`cart:${record.id}`, record);
    this.ctx.storage.kv.put(`action:${actionId}`, record.id);
    this.#pruneCarts();
    try {
      await queue.submitAction(actionId, {
        title: "Prepare Revolution Food cart",
        description: `Prepare ${items.reduce((sum, item) => sum + item.quantity, 0)} meals for ${window.label}. No order or payment is placed.`,
        implementsRevert: false,
        autoApprovable: true,
        actionKind: CART_ACTION,
      });
    } catch (error) {
      this.ctx.storage.kv.delete(`cart:${record.id}`);
      this.ctx.storage.kv.delete(`action:${actionId}`);
      throw error;
    }
    return this.readCart(record.id);
  }
  #record(id: string): CartRecord {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error("Carrinho inválido.");
    const record = this.ctx.storage.kv.get<CartRecord>(`cart:${id}`);
    if (!record || Date.now() - record.createdAt > CART_TTL)
      throw new Error("Este carrinho expirou. Prepare um novo carrinho.");
    return record;
  }
  async readCart(id: string): Promise<PreparedMealCartResult> {
    this.#pruneCarts();
    const record = this.#record(id);
    return {
      externalCartId: id,
      status: record.status,
      checkoutUrl: record.status === "ready" ? record.checkoutUrl : undefined,
      message: record.message,
    };
  }
  async applyAction(actionId: number): Promise<void> {
    const id = this.ctx.storage.kv.get<string>(`action:${actionId}`);
    if (!id) throw new Error("Unknown cart action");
    if (this.#building.has(id)) return this.#building.get(id)!;
    const work = (async () => {
      const record = this.#record(id);
      if (record.status === "ready") return;
      record.status = "building";
      delete record.message;
      this.ctx.storage.kv.put(`cart:${id}`, record);
      try {
        const lines = groupCartItems(record.items, await fetchMenu(false));
        const result = await populateCart(
          lines,
          record.delivery,
          record.token,
          (token) => {
            record.token = token;
            this.ctx.storage.kv.put(`cart:${id}`, record);
          },
        );
        record.status = "ready";
        record.checkoutUrl = result.checkoutUrl;
      } catch (error) {
        record.status = "failed";
        record.message =
          "Não foi possível preparar o carrinho. Confirme a entrega e tente novamente.";
        logger.warn("cart preparation failed", {
          event: "cart.prepare.failed",
          error,
        });
        throw error;
      } finally {
        this.ctx.storage.kv.put(`cart:${id}`, record);
      }
    })().finally(() => this.#building.delete(id));
    this.#building.set(id, work);
    return work;
  }
  async rejectAction(actionId: number): Promise<void> {
    const id = this.ctx.storage.kv.get<string>(`action:${actionId}`);
    if (!id) return;
    const record = this.#record(id);
    record.status = "failed";
    record.message = "A preparação do carrinho foi cancelada.";
    this.ctx.storage.kv.put(`cart:${id}`, record);
    this.ctx.storage.kv.delete(`action:${actionId}`);
  }
  async revertAction(_id: number): Promise<void> {
    throw new Error("Cart preparation cannot be reverted automatically.");
  }
  #pruneCarts(): void {
    for (const [key, record] of this.ctx.storage.kv.list<CartRecord>({
      prefix: "cart:",
    })) {
      if (record.createdAt + CART_TTL <= Date.now()) {
        this.ctx.storage.kv.delete(key);
        this.ctx.storage.kv.delete(`action:${record.actionId}`);
      }
    }
  }
}
class Configurator extends RpcTarget {
  async resourceUrl(): Promise<string> {
    return RESOURCE.urlPattern;
  }
}
/** Public-data observer policy: every collaborator can read the public menu. */
export class RevolutionVerifier extends WorkerEntrypoint<Cloudflare.Env> {
  verify(): void {}
}
/** Credential-free account; resources are connected explicitly, never asserted ambient. */
@validateRpc()
export class RevolutionAccount
  extends WorkerEntrypoint<Cloudflare.Env>
  implements GatekeeperUser
{
  async describe(): Promise<AccountDescription> {
    return {
      displayName: "Revolution Food",
      avatar: { url: "https://therevolutionfood.pt/favicon.ico" },
    };
  }
  async getSupportedResources(): Promise<SupportedResource[]> {
    return [RESOURCE];
  }
  async getGatekeeperClassFor(url: string): Promise<{
    class: DurableObjectClass<Gatekeeper<RevolutionFoodConnector>>;
    resource: SupportedResource;
  }> {
    if (url.replace(/\/$/, "") !== ORIGIN)
      throw new Error("Unsupported resource.");
    return {
      class: this.ctx.exports.RevolutionGatekeeper({ props: {} }),
      resource: RESOURCE,
    };
  }
  async startResourceConfigurator(
    pattern: string,
  ): Promise<ResourceConfiguratorFrame> {
    if (pattern !== RESOURCE.urlPattern)
      throw new Error("Unsupported resource.");
    return { iframeHtml: CONFIGURATOR, ui: new RpcStub(new Configurator()) };
  }
  async ensureResources(_patterns: string[]): Promise<{ url?: string }> {
    return {};
  }
  async revoke(): Promise<void> {}
  async reconnect(): Promise<{ url: string }> {
    return { url: RESOURCE.urlPattern };
  }
  async commitReconnect(_stageId: string): Promise<void> {
    throw new Error("Revolution Food has no reconnect flow.");
  }
  async getAuthenticatedEmail(): Promise<string | null> {
    return null;
  }
  @skipRpcValidation()
  async getVerifier(): Promise<Fetcher<GatekeeperUserVerifier>> {
    return this.ctx.exports.RevolutionVerifier({ props: {} });
  }
}
/** Vendor entrypoint discovered through the deployment's explicit service binding. */
@validateRpc()
export class GatekeeperVendor extends WorkerEntrypoint<Cloudflare.Env> {
  async describe(): Promise<VendorDescription> {
    return {
      displayName: "Revolution Food",
      url: RESOURCE.urlPattern,
      color: "#234b3b",
      tagline: "Refeições preparadas para a semana",
      description: RESOURCE.description,
      autoProvisionsAccount: true,
      providesAuth: false,
    };
  }
  @skipRpcValidation()
  async createAccount(): Promise<Fetcher<GatekeeperUser>> {
    return this.ctx.exports.RevolutionAccount({ props: {} });
  }
  async connectAccount(
    _callback: Fetcher<GatekeeperConnectCallback>,
    _options?: GatekeeperConnectOptions,
  ): Promise<{ url: string }> {
    throw new Error("No authentication required.");
  }
  async getSupportedResources(_options?: {
    userId?: string;
  }): Promise<SupportedResource[]> {
    return [RESOURCE];
  }
  async getTypeScriptTypes(): Promise<string> {
    return TYPES;
  }
  async fetch(): Promise<Response> {
    return new Response("Revolution Food connector");
  }
}
