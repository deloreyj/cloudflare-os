import {
  DurableObject,
  type RpcStub,
  type RpcTarget,
} from "cloudflare:workers";
import type {
  GadgetApi,
  MealPlanEntry,
  PreparedMenu,
  PreparedMealProvider,
  PreparedMealCartItem,
  CartHandoffResponse,
  CartItemInput,
  ContinenteStore,
  Ingredient,
  Meal,
  MealSlot,
  NewGroceryItemInput,
  NewMealInput,
  PlannerState,
  Product,
  ProductSearchResponse,
  StateSubscriber,
  StoreSearchResponse,
} from "../shared/api";
import { MEAL_SLOTS } from "../shared/api";

import { normalizeContinenteProduct } from "./continente";
import { migrateEntries, removeRecipe } from "../shared/domain";

const STATE_KEY = "meal-planner-state";

const DEFAULT_STORE: ContinenteStore = {
  id: "col-2-store",
  name: "Continente Amadora - Drive (Parque Coberto)",
  address: "Estrada Nacional 249/1 Venteira",
  city: "Amadora",
  postalCode: "2724-520",
  latitude: 38.741366,
  longitude: -9.232837,
  distanceKm: 0,
  supportsPickup: true,
};

const ingredient = (
  id: string,
  name: string,
  amount: number,
  unit: string,
  aisle: string,
): Ingredient => ({ id, name, amount, unit, aisle });

const DEFAULT_MEALS: Meal[] = [
  {
    id: "lemon-chicken",
    name: "Frango assado com limão",
    emoji: "🍋",
    kind: "recipe",
    time: 45,
    servings: 4,
    tags: ["Família", "Proteína"],
    ingredients: [
      ingredient("chicken", "Frango", 800, "g", "Carne e peixe"),
      ingredient("potato", "Batata", 1, "kg", "Fruta e legumes"),
      ingredient("lemon", "Limão", 2, "un", "Fruta e legumes"),
      ingredient("rosemary", "Alecrim", 1, "emb", "Mercearia"),
    ],
  },
  {
    id: "salmon-rice",
    name: "Salmão com arroz e brócolos",
    emoji: "🐟",
    kind: "recipe",
    time: 30,
    servings: 4,
    tags: ["Rápido", "Proteína"],
    ingredients: [
      ingredient("salmon", "Salmão", 4, "un", "Carne e peixe"),
      ingredient("basmati", "Arroz basmati", 300, "g", "Mercearia"),
      ingredient("broccoli", "Brócolos", 500, "g", "Fruta e legumes"),
    ],
  },
  {
    id: "veggie-pasta",
    name: "Massa cremosa de legumes",
    emoji: "🍝",
    kind: "recipe",
    time: 25,
    servings: 4,
    tags: ["Vegetariano", "Rápido"],
    ingredients: [
      ingredient("penne", "Massa penne", 400, "g", "Mercearia"),
      ingredient("courgette", "Curgete", 2, "un", "Fruta e legumes"),
      ingredient("tomato", "Tomate cherry", 250, "g", "Fruta e legumes"),
      ingredient("cream", "Natas", 200, "ml", "Laticínios"),
      ingredient("parmesan", "Parmesão", 100, "g", "Laticínios"),
    ],
  },
  {
    id: "chickpea-curry",
    name: "Caril de grão e espinafres",
    emoji: "🥘",
    kind: "recipe",
    time: 30,
    servings: 4,
    tags: ["Vegan", "Económico"],
    ingredients: [
      ingredient("chickpeas", "Grão-de-bico", 2, "latas", "Mercearia"),
      ingredient("coconut", "Leite de coco", 400, "ml", "Mercearia"),
      ingredient("spinach", "Espinafres", 300, "g", "Fruta e legumes"),
      ingredient("curry", "Caril em pó", 1, "emb", "Mercearia"),
      ingredient("curry-rice", "Arroz", 300, "g", "Mercearia"),
    ],
  },
  {
    id: "turkey-wraps",
    name: "Wraps de peru crocantes",
    emoji: "🌯",
    kind: "recipe",
    time: 20,
    servings: 4,
    tags: ["Rápido", "Família"],
    ingredients: [
      ingredient("turkey", "Peru", 600, "g", "Carne e peixe"),
      ingredient("tortilla", "Tortilhas", 8, "un", "Padaria"),
      ingredient("lettuce", "Alface", 1, "un", "Fruta e legumes"),
      ingredient("wrap-tomato", "Tomate", 3, "un", "Fruta e legumes"),
      ingredient("yogurt", "Iogurte natural", 2, "un", "Laticínios"),
    ],
  },
  {
    id: "soup-toast",
    name: "Sopa de legumes e tostas",
    emoji: "🥣",
    kind: "recipe",
    time: 35,
    servings: 4,
    tags: ["Vegetariano", "Económico"],
    ingredients: [
      ingredient("soup", "Legumes para sopa", 1, "kg", "Fruta e legumes"),
      ingredient("bread", "Pão", 1, "un", "Padaria"),
      ingredient("cheese", "Queijo fatiado", 200, "g", "Laticínios"),
    ],
  },
];

import type {
  ContinenteCatalog,
  ContinenteCart,
} from "../../../cloudflare-os-release/packages/gatekeeper-continente/src/types";
interface Env {
  REVOLUTION_FOOD?: PreparedMealProvider;
  CONTINENTE?: RpcStub<ContinenteCatalog & RpcTarget>;
  CONTINENTE_CART?: RpcStub<ContinenteCart & RpcTarget>;
}

const EMBEDDABLE_IMAGE_TYPES = new Set([
  "image/avif",
  "image/gif",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

function imageDataUrl(
  contentType: string,
  data: ArrayBuffer,
): string | undefined {
  const normalizedType = contentType.toLowerCase();
  if (
    !EMBEDDABLE_IMAGE_TYPES.has(normalizedType) ||
    data.byteLength === 0 ||
    data.byteLength > 90000
  )
    return undefined;
  const bytes = new Uint8Array(data);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return `data:${normalizedType};base64,${btoa(binary)}`;
}

export class Gadget extends DurableObject<Env> implements GadgetApi {
  private readonly subscribers = new Set<StateSubscriber>();

  private initialState(): PlannerState {
    return {
      entries: [],
      schemaVersion: 2,
      meals: structuredClone(DEFAULT_MEALS),
      plan: {},
      manualGroceries: [],
      checked: {},
      products: {},
      selectedStore: structuredClone(DEFAULT_STORE),
      servings: 4,
      updatedAt: Date.now(),
    };
  }

  async getState(): Promise<PlannerState> {
    const state =
      (await this.ctx.storage.get<PlannerState>(STATE_KEY)) ??
      this.initialState();
    const thumbnails = await this.ctx.storage.list<string>({
      prefix: "thumbnail:",
    });
    const hydrate = (product: Product | undefined) =>
      product && {
        ...product,
        imageUrl: product.imageUrl ?? thumbnails.get(`thumbnail:${product.id}`),
      };
    return {
      ...state,
      products: Object.fromEntries(
        Object.entries(state.products).map(([key, p]) => [key, hydrate(p)!]),
      ),
      entries: migrateEntries(state).map((e) =>
        e.type === "prepared"
          ? {
              ...e,
              meal: {
                ...e.meal,
                imageUrl: thumbnails.get(
                  `thumbnail:revolution:${e.providerProductId}`,
                ),
              },
            }
          : e,
      ),
      manualGroceries: state.manualGroceries ?? [],
      selectedStore: Object.prototype.hasOwnProperty.call(
        state,
        "selectedStore",
      )
        ? state.selectedStore
        : structuredClone(DEFAULT_STORE),
      meals: state.meals.map((meal) => {
        const kind = meal.kind ?? "recipe";
        if (kind !== "eat-out")
          return {
            ...meal,
            kind,
            ingredients: meal.ingredients.map((i) => ({
              ...i,
              preferredProduct: hydrate(
                i.preferredProduct ??
                  state.products[
                    `${i.name.toLocaleLowerCase("pt-PT")}|${i.unit}`
                  ],
              ),
            })),
          };
        const { estimatedCost, ...outsideMeal } = meal;
        const legacyPricePerPerson =
          estimatedCost && meal.servings
            ? Math.round((estimatedCost / meal.servings) * 100) / 100
            : undefined;
        return {
          ...outsideMeal,
          kind,
          time: 0,
          servings: 1,
          ...((meal.pricePerPerson ?? legacyPricePerPerson)
            ? { pricePerPerson: meal.pricePerPerson ?? legacyPricePerPerson }
            : {}),
        };
      }),
    };
  }

  private async save(state: PlannerState): Promise<PlannerState> {
    const next = { ...state, updatedAt: Date.now() };
    // Images live in separate bounded values, keeping the durable recipe/plan document small.
    const persisted = structuredClone(next);
    const images: Record<string, string> = {};
    const strip = (product?: Product) => {
      if (
        product?.id &&
        product.imageUrl?.startsWith("data:") &&
        product.imageUrl.length <= 125000
      )
        images[`thumbnail:${product.id}`] = product.imageUrl;
      if (product) delete product.imageUrl;
    };
    Object.values(persisted.products).forEach(strip);
    persisted.meals.forEach((m) =>
      m.ingredients.forEach((i) => strip(i.preferredProduct)),
    );
    persisted.entries.forEach((e) => {
      if (e.type === "prepared") {
        if (
          e.meal.imageUrl?.startsWith("data:") &&
          e.meal.imageUrl.length <= 125000
        )
          images[`thumbnail:revolution:${e.providerProductId}`] =
            e.meal.imageUrl;
        delete e.meal.imageUrl;
      }
    });
    if (Object.keys(images).length) await this.ctx.storage.put(images);
    if (!(await this.ctx.storage.get("pre-v2-backup"))) {
      const previous = await this.ctx.storage.get(STATE_KEY);
      if (previous) await this.ctx.storage.put("pre-v2-backup", previous);
    }
    await this.ctx.storage.put(STATE_KEY, persisted);
    for (const subscriber of this.subscribers) {
      try {
        subscriber.update(next);
      } catch {
        this.subscribers.delete(subscriber);
      }
    }
    return next;
  }

  async subscribe(callback: StateSubscriber): Promise<PlannerState> {
    const subscriber =
      "dup" in callback
        ? (callback as StateSubscriber & { dup(): StateSubscriber }).dup()
        : callback;
    this.subscribers.add(subscriber);
    if ("onRpcBroken" in subscriber) {
      (
        subscriber as StateSubscriber & {
          onRpcBroken(handler: () => void): void;
        }
      ).onRpcBroken(() => this.subscribers.delete(subscriber));
    }
    return this.getState();
  }

  async setPackageCount(
    key: string,
    signature: string,
    quantity: number,
  ): Promise<PlannerState> {
    return this.ctx.blockConcurrencyWhile(async () => {
      if (
        !Number.isInteger(quantity) ||
        quantity < 1 ||
        quantity > 99 ||
        key.length > 300 ||
        signature.length > 600
      )
        throw new Error("Reveja a quantidade de embalagens.");
      const state = await this.getState();
      return this.save({
        ...state,
        packageCounts: {
          ...state.packageCounts,
          [key]: { signature, quantity },
        },
      });
    });
  }

  async deleteRecipe(id: string): Promise<PlannerState> {
    return this.ctx.blockConcurrencyWhile(async () => {
      const state = await this.getState();
      return this.save(removeRecipe(state, id));
    });
  }

  async saveRecipe(input: NewMealInput): Promise<PlannerState> {
    return this.ctx.blockConcurrencyWhile(async () => {
      const state = await this.getState();
      if (!input.name.trim()) throw new Error("Adicione o nome da receita.");
      const existing = input.id
        ? state.meals.find((m) => m.id === input.id)
        : undefined;
      if (input.id && !existing) throw new Error("Receita não encontrada.");
      const id = existing?.id ?? `custom-${crypto.randomUUID()}`;
      const meal: Meal = {
        id,
        name: input.name.trim().slice(0, 100),
        kind: "recipe",
        emoji: existing?.emoji ?? "",
        time: existing?.time ?? 0,
        tags: existing?.tags ?? [],
        servings: existing?.servings ?? state.servings,
        instructions: input.instructions?.trim().slice(0, 20000),
        ingredients: input.ingredients
          .filter((i) => i.name.trim())
          .map((i, n) => {
            if (!Number.isFinite(i.amount) || i.amount < 0)
              throw new Error("Reveja a quantidade do ingrediente.");
            return {
              ...i,
              id: `${id}:${n}`,
              name: i.name.trim().slice(0, 100),
              unit: i.unit.trim().slice(0, 16),
              aisle: i.aisle || "Outros",
            };
          }),
      };
      return this.save({
        ...state,
        meals: existing
          ? state.meals.map((m) => (m.id === id ? meal : m))
          : [...state.meals, meal],
        checked: Object.fromEntries(
          Object.entries(state.checked).filter(([key]) =>
            key.startsWith("manual:"),
          ),
        ),
      });
    });
  }

  async saveEntry(entry: MealPlanEntry): Promise<PlannerState> {
    return this.ctx.blockConcurrencyWhile(async () => {
      const state = await this.getState();
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(entry.date) ||
        !MEAL_SLOTS.includes(entry.mealSlot) ||
        !entry.id
      )
        throw new Error("Escolha um dia e uma refeição válidos.");
      if (
        entry.type === "recipe" &&
        !state.meals.some((m) => m.id === entry.recipeId && m.kind === "recipe")
      )
        throw new Error("Receita não encontrada.");
      if (
        entry.type === "prepared" &&
        (!Number.isInteger(entry.quantity) ||
          entry.quantity < 1 ||
          entry.quantity > 99 ||
          !entry.meal ||
          entry.meal.externalId !== entry.providerProductId ||
          (entry.meal.variants.length > 0 &&
            !entry.meal.variants.some((v) => v.externalId === entry.variantId)))
      )
        throw new Error("Escolha uma opção e quantidade válidas.");
      if (entry.type === "custom" && !entry.name.trim())
        throw new Error("Dê um nome à refeição.");
      if (
        !["recipe", "prepared", "dining-out", "leftovers", "custom"].includes(
          entry.type,
        )
      )
        throw new Error("Tipo de refeição inválido.");
      return this.save({
        ...state,
        entries: [...state.entries.filter((e) => e.id !== entry.id), entry],
        checked: Object.fromEntries(
          Object.entries(state.checked).filter(([key]) =>
            key.startsWith("manual:"),
          ),
        ),
      });
    });
  }

  async removeEntry(id: string): Promise<PlannerState> {
    return this.ctx.blockConcurrencyWhile(async () => {
      const state = await this.getState();
      return this.save({
        ...state,
        entries: state.entries.filter((e) => e.id !== id),
        checked: Object.fromEntries(
          Object.entries(state.checked).filter(([key]) =>
            key.startsWith("manual:"),
          ),
        ),
      });
    });
  }

  async getPreparedMenu(refresh = false): Promise<PreparedMenu> {
    if (!this.env.REVOLUTION_FOOD)
      return {
        available: false,
        meals: [],
        message:
          "Ligue o conector Revolution Food para ver o menu desta semana.",
      };
    return this.env.REVOLUTION_FOOD.getCurrentMenu(refresh);
  }

  async getPreparedDeliveryOptions(postalCode: string) {
    if (!this.env.REVOLUTION_FOOD)
      throw new Error("Ligue o conector Revolution Food.");
    return this.env.REVOLUTION_FOOD.getDeliveryOptions(postalCode);
  }

  async setPreparedDelivery(
    delivery: import("../shared/api").DeliverySelection,
  ): Promise<PlannerState> {
    const city = delivery.city?.trim() ?? "";
    if (city.length > 100 || (delivery.windowId && !city))
      throw new Error("Introduza a localidade de entrega.");
    const options = await this.getPreparedDeliveryOptions(delivery.postalCode);
    const window = options.windows.find(
      (w) => w.externalId === delivery.windowId,
    );
    if (delivery.windowId && !window)
      throw new Error("Escolha uma entrega disponível.");
    return this.ctx.blockConcurrencyWhile(async () =>
      this.save({
        ...(await this.getState()),
        preparedDelivery: {
          postalCode: options.postalCode,
          city,
          windowId: window?.externalId ?? "",
          label: window?.label,
        },
      }),
    );
  }

  async createPreparedCart(items: PreparedMealCartItem[]) {
    if (!this.env.REVOLUTION_FOOD)
      throw new Error("Ligue o conector Revolution Food.");
    const delivery = (await this.getState()).preparedDelivery;
    if (!delivery?.windowId) throw new Error("Escolha a entrega primeiro.");
    return this.env.REVOLUTION_FOOD.createCart(items, delivery);
  }

  async getPreparedCart(id: string) {
    if (!this.env.REVOLUTION_FOOD)
      throw new Error("Ligue o conector Revolution Food.");
    return this.env.REVOLUTION_FOOD.getCart(id);
  }

  async assignMeal(
    date: string,
    slot: MealSlot,
    mealId: string | null,
  ): Promise<PlannerState> {
    return this.ctx.blockConcurrencyWhile(async () => {
      const state = await this.getState();
      const day = { ...state.plan[date] };
      if (mealId && state.meals.some((meal) => meal.id === mealId))
        day[slot] = mealId;
      else delete day[slot];
      const plan = { ...state.plan, [date]: day };
      if (!MEAL_SLOTS.some((candidate) => day[candidate])) delete plan[date];
      return this.save({
        ...state,
        plan,
        checked: Object.fromEntries(
          Object.entries(state.checked).filter(([key]) =>
            key.startsWith("manual:"),
          ),
        ),
      });
    });
  }

  async setServings(servings: number): Promise<PlannerState> {
    return this.ctx.blockConcurrencyWhile(async () => {
      if (!Number.isFinite(servings))
        throw new Error("Escolha um número de pessoas válido.");
      const state = await this.getState();
      return this.save({
        ...state,
        servings: Math.min(12, Math.max(1, Math.round(servings))),
        checked: Object.fromEntries(
          Object.entries(state.checked).filter(([key]) =>
            key.startsWith("manual:"),
          ),
        ),
      });
    });
  }

  async toggleChecked(key: string): Promise<PlannerState> {
    return this.ctx.blockConcurrencyWhile(async () => {
      const state = await this.getState();
      return this.save({
        ...state,
        checked: { ...state.checked, [key]: !state.checked[key] },
      });
    });
  }

  async setProduct(key: string, product: Product): Promise<PlannerState> {
    return this.ctx.blockConcurrencyWhile(async () => {
      const state = await this.getState();
      const persistedProduct = { ...product };
      // Keep mapped thumbnails visible in recipe and grocery rows.
      return this.save({
        ...state,
        products: { ...state.products, [key]: persistedProduct },
      });
    });
  }

  async addGroceryItem(input: NewGroceryItemInput): Promise<PlannerState> {
    return this.ctx.blockConcurrencyWhile(async () => {
      const state = await this.getState();
      const name = input.name.trim().slice(0, 80);
      if (!name) throw new Error("Adicione o nome do artigo.");
      const item = {
        id: crypto.randomUUID(),
        name,
        amount: Math.max(0.01, Number(input.amount) || 1),
        unit: input.unit.trim().slice(0, 16) || "un",
        aisle: "Outros",
      };
      return this.save({
        ...state,
        manualGroceries: [...state.manualGroceries, item],
      });
    });
  }

  async deleteGroceryItem(id: string): Promise<PlannerState> {
    return this.ctx.blockConcurrencyWhile(async () => {
      const state = await this.getState();
      const key = `manual:${id}`;
      const checked = { ...state.checked };
      const products = { ...state.products };
      delete checked[key];
      delete products[key];
      return this.save({
        ...state,
        manualGroceries: state.manualGroceries.filter((item) => item.id !== id),
        checked,
        products,
      });
    });
  }

  async addMeal(input: NewMealInput): Promise<PlannerState> {
    return this.ctx.blockConcurrencyWhile(async () => {
      const state = await this.getState();
      const name = input.name.trim().slice(0, 100);
      const kind = input.kind ?? "recipe";
      if (
        !name ||
        (kind === "recipe" && input.ingredients.length === 0) ||
        (kind === "eat-out" && !(Number(input.pricePerPerson) > 0))
      ) {
        throw new Error(
          kind === "recipe"
            ? "Adicione um nome e pelo menos um ingrediente."
            : kind === "eat-out"
              ? "Adicione um nome e um preço por pessoa."
              : "Adicione um nome.",
        );
      }
      const id = `custom-${crypto.randomUUID()}`;
      const meal: Meal = {
        id,
        name,
        emoji: input.emoji.trim().slice(0, 8) || "🍽️",
        kind,
        ...(kind === "eat-out"
          ? {
              pricePerPerson:
                Math.round(Number(input.pricePerPerson) * 100) / 100,
            }
          : Number(input.estimatedCost) > 0
            ? {
                estimatedCost:
                  Math.round(Number(input.estimatedCost) * 100) / 100,
              }
            : {}),
        time:
          kind === "eat-out"
            ? 0
            : Math.min(240, Math.max(5, Math.round(input.time))),
        servings:
          kind === "eat-out"
            ? 1
            : Math.min(12, Math.max(1, Math.round(input.servings))),
        tags:
          kind === "prepared"
            ? ["Preparada"]
            : kind === "eat-out"
              ? ["Fora"]
              : ["Personalizada"],
        ingredients:
          kind === "recipe"
            ? input.ingredients
                .filter((item) => item.name.trim())
                .map((item, index) => ({
                  ...item,
                  id: `${id}-${index}`,
                  name: item.name.trim().slice(0, 80),
                  amount: Math.max(0, Number(item.amount) || 0),
                  unit: item.unit.trim().slice(0, 16),
                  aisle: item.aisle.trim().slice(0, 40) || "Outros",
                }))
            : [],
      };
      return this.save({ ...state, meals: [...state.meals, meal] });
    });
  }

  async deleteMeal(mealId: string): Promise<PlannerState> {
    return this.ctx.blockConcurrencyWhile(async () => {
      if (!mealId.startsWith("custom-")) return this.getState();
      const state = await this.getState();
      const plan = Object.fromEntries(
        Object.entries(state.plan)
          .map(([date, slots]) => [
            date,
            Object.fromEntries(
              Object.entries(slots).filter(([, id]) => id !== mealId),
            ),
          ])
          .filter(([, slots]) => Object.keys(slots).length),
      );
      return this.save({
        ...state,
        meals: state.meals.filter((meal) => meal.id !== mealId),
        plan,
      });
    });
  }

  async findStores(
    latitude: number,
    longitude: number,
  ): Promise<StoreSearchResponse> {
    if (!this.env.CONTINENTE) {
      return {
        available: false,
        stores: [],
        message: "Ligue o conector Continente para escolher uma loja.",
      };
    }
    try {
      const stores = await this.env.CONTINENTE.findStores(
        latitude,
        longitude,
        25,
      );
      return {
        available: true,
        stores: stores.filter((store) => store.id && store.name).slice(0, 12),
      };
    } catch {
      return {
        available: false,
        stores: [],
        message: "Não foi possível encontrar lojas próximas.",
      };
    }
  }

  async setStore(store: ContinenteStore | null): Promise<PlannerState> {
    return this.ctx.blockConcurrencyWhile(async () => {
      const state = await this.getState();
      if (!store)
        return this.save({ ...state, selectedStore: null, products: {} });
      if (
        !/^col-\d{1,10}-store$/.test(store.id) ||
        !/^\d{4}-\d{3}$/.test(store.postalCode) ||
        !Number.isFinite(store.latitude) ||
        !Number.isFinite(store.longitude)
      ) {
        throw new Error("Escolha uma loja Continente válida.");
      }
      return this.save({ ...state, selectedStore: store, products: {} });
    });
  }

  async refreshSavedProducts(): Promise<PlannerState> {
    if (!this.env.CONTINENTE) return this.getState();
    const snapshot = await this.getState();
    const products = [
      ...Object.values(snapshot.products),
      ...snapshot.meals.flatMap((m) =>
        m.ingredients.flatMap((i) =>
          i.preferredProduct ? [i.preferredProduct] : [],
        ),
      ),
    ];
    const ids = [
      ...new Set(
        products
          .filter((p) => p.id && (!p.imageUrl || !p.packageLabel))
          .map((p) => p.id!),
      ),
    ].slice(0, 12);
    const refreshed = new Map<string, Product>();
    await Promise.all(
      ids.map(async (id) => {
        const capability = this.env.CONTINENTE!.getProduct(id);
        try {
          const [details, image] = await Promise.all([
            capability.getDetails(),
            capability.getImage().catch(() => null),
          ]);
          refreshed.set(id, {
            ...normalizeContinenteProduct(details),
            imageUrl: image
              ? imageDataUrl(image.contentType, image.data)
              : undefined,
          });
        } catch {
          /* Retain existing mappings when the catalogue is temporarily unavailable. */
        } finally {
          (await capability)[Symbol.dispose]?.();
        }
      }),
    );
    if (!refreshed.size) return this.getState();
    return this.ctx.blockConcurrencyWhile(async () => {
      const current = await this.getState();
      const update = (p: Product) => refreshed.get(p.id ?? "") ?? p;
      return this.save({
        ...current,
        products: Object.fromEntries(
          Object.entries(current.products).map(([key, p]) => [key, update(p)]),
        ),
        meals: current.meals.map((m) => ({
          ...m,
          ingredients: m.ingredients.map((i) => ({
            ...i,
            preferredProduct: i.preferredProduct
              ? update(i.preferredProduct)
              : undefined,
          })),
        })),
      });
    });
  }

  async searchProducts(
    query: string,
    dietaryRequirements?: string[],
  ): Promise<ProductSearchResponse> {
    const allowed = new Set([
      "vegan",
      "vegetarian",
      "gluten-free",
      "lactose-free",
      "organic",
      "low-salt",
    ]);
    const diets = dietaryRequirements?.filter(
      (
        item,
      ): item is
        "vegan" | "vegetarian" | "gluten-free" | "lactose-free" | "organic" =>
        allowed.has(item) && item !== "low-salt",
    );
    if (!this.env.CONTINENTE)
      return {
        available: false,
        products: [],
        message:
          "Ligue o conector Continente para consultar produtos e preços.",
      };
    try {
      const state = await this.getState();
      const result = await this.env.CONTINENTE.searchProducts(
        query.trim().slice(0, 100),
        {
          limit: 12,
          sort: "relevance",
          ...(diets?.length ? { dietaryRequirements: diets } : {}),
          ...(state.selectedStore ? { store: state.selectedStore } : {}),
        },
      );
      const products = await Promise.all(
        (result.products ?? []).map(async (product) => {
          const capability = this.env.CONTINENTE!.getProduct(product.id);
          let normalized = normalizeContinenteProduct(product);
          try {
            const [image, details] = await Promise.all([
              capability.getImage(),
              capability.getDetails().catch(() => undefined),
            ]);
            if (details) normalized = normalizeContinenteProduct(details);
            return {
              ...normalized,
              provider: "continente" as const,
              imageUrl: image
                ? imageDataUrl(image.contentType, image.data)
                : undefined,
            };
          } catch {
            // A missing image should not remove an otherwise useful catalogue result.
            return { ...normalized, imageUrl: undefined };
          } finally {
            const dispose = (Symbol as unknown as { dispose?: symbol }).dispose;
            if (dispose)
              (
                capability as unknown as Record<
                  symbol,
                  (() => void) | undefined
                >
              )[dispose]?.();
          }
        }),
      );
      return { available: true, products };
    } catch {
      return {
        available: false,
        products: [],
        message: "Não foi possível consultar o Continente agora.",
      };
    }
  }

  async addProductsToCart(
    items: CartItemInput[],
  ): Promise<CartHandoffResponse> {
    if (!this.env.CONTINENTE_CART) {
      return {
        available: false,
        itemCount: 0,
        issues: [],
        message: "Ligue o carrinho Continente para enviar a lista.",
      };
    }
    const state = await this.getState();
    if (!state.selectedStore) {
      return {
        available: false,
        itemCount: 0,
        issues: [],
        message: "Escolha uma loja Continente primeiro.",
      };
    }
    if (
      items.length > 50 ||
      items.some(
        (item) =>
          !Number.isInteger(item.quantity) ||
          item.quantity < 1 ||
          item.quantity > 99,
      )
    )
      throw new Error(
        "Reveja as quantidades: até 50 produtos e 99 embalagens por produto.",
      );
    const normalized = items.map((item) => ({
      productId: String(item.productId),
      quantity: item.quantity,
    }));
    if (
      !normalized.length ||
      normalized.some((item) => !/^\d{1,20}$/.test(item.productId))
    ) {
      throw new Error(
        "Associe pelo menos um produto Continente válido à lista.",
      );
    }
    try {
      const result = await this.env.CONTINENTE_CART.addItems(
        normalized,
        state.selectedStore,
      );
      return {
        available: true,
        checkoutUrl: result.cart.checkoutUrl,
        itemCount: normalized.length,
        issues: result.issues,
      };
    } catch (caught) {
      return {
        available: false,
        itemCount: 0,
        issues: [],
        message:
          caught instanceof Error
            ? caught.message
            : "Não foi possível atualizar o carrinho Continente.",
      };
    }
  }
}
