export const MEAL_SLOTS = ["breakfast", "lunch", "dinner", "other"] as const;
export type MealSlot = (typeof MEAL_SLOTS)[number];
export type MealKind = "recipe" | "prepared" | "eat-out";

export interface Ingredient {
  id: string;
  name: string;
  amount: number;
  unit: string;
  aisle: string;
  preferredProduct?: Product;
}

export interface Meal {
  id: string;
  name: string;
  emoji: string;
  kind: MealKind;
  estimatedCost?: number;
  pricePerPerson?: number;
  time: number;
  servings: number;
  instructions?: string;
  tags: string[];
  ingredients: Ingredient[];
}

export interface ProductPrice {
  amount: number;
  formatted?: string;
}

export interface Product {
  provider?: "continente";
  packageQuantity?: number;
  packageUnit?: string;
  packageLabel?: string;
  id?: string;
  name: string;
  brand?: string;
  imageUrl?: string;
  url?: string;
  price?: ProductPrice;
  unitPrice?: string;
}

export interface ContinenteStore {
  id: string;
  name: string;
  address: string;
  city: string;
  postalCode: string;
  latitude: number;
  longitude: number;
  distanceKm: number;
  supportsPickup: boolean;
}

export interface PlannerState {
  preparedDelivery?: DeliverySelection & { label?: string };
  entries: MealPlanEntry[];
  schemaVersion?: number;
  packageCounts?: Record<string, { signature: string; quantity: number }>;
  meals: Meal[];
  plan: Record<string, Partial<Record<MealSlot, string>>>;
  manualGroceries: ManualGroceryItem[];
  checked: Record<string, boolean>;
  products: Record<string, Product>;
  selectedStore: ContinenteStore | null;
  servings: number;
  updatedAt: number;
}

export interface GroceryItem extends Ingredient {
  key: string;
  mealCount: number;
  sourceRecipes: { recipeId: string; recipeName: string }[];
  manualId?: string;
  product?: Product;
  checked: boolean;
}

export interface ManualGroceryItem {
  id: string;
  name: string;
  amount: number;
  unit: string;
  aisle: string;
}

export type NewGroceryItemInput = Omit<ManualGroceryItem, "id" | "aisle">;

export interface NewMealInput {
  id?: string;
  instructions?: string;
  name: string;
  emoji: string;
  kind: MealKind;
  estimatedCost?: number;
  pricePerPerson?: number;
  time: number;
  servings: number;
  ingredients: Array<Omit<Ingredient, "id">>;
}

export interface ProductSearchResponse {
  available: boolean;
  products: Product[];
  message?: string;
}

export interface StoreSearchResponse {
  available: boolean;
  stores: ContinenteStore[];
  message?: string;
}

export interface CartItemInput {
  productId: string;
  quantity: number;
}

export interface CartIssue {
  productId: string;
  requestedQuantity: number;
  acceptedQuantity?: number;
  reason: "unavailable" | "not-found" | "quantity-adjusted";
}

export interface CartHandoffResponse {
  available: boolean;
  checkoutUrl?: string;
  itemCount: number;
  issues: CartIssue[];
  message?: string;
}

export interface StateSubscriber {
  update(state: PlannerState): void;
}

export interface GadgetApi {
  refreshSavedProducts(): Promise<PlannerState>;
  setPackageCount(
    key: string,
    signature: string,
    quantity: number,
  ): Promise<PlannerState>;
  deleteRecipe(id: string): Promise<PlannerState>;
  saveRecipe(input: NewMealInput): Promise<PlannerState>;
  saveEntry(entry: MealPlanEntry): Promise<PlannerState>;
  removeEntry(id: string): Promise<PlannerState>;
  getPreparedMenu(refresh?: boolean): Promise<PreparedMenu>;
  getPreparedDeliveryOptions(postalCode: string): Promise<DeliveryOptions>;
  setPreparedDelivery(delivery: DeliverySelection): Promise<PlannerState>;
  getPreparedCart(id: string): Promise<PreparedMealCartResult>;
  createPreparedCart(
    items: PreparedMealCartItem[],
  ): Promise<PreparedMealCartResult>;
  getState(): Promise<PlannerState>;
  subscribe(callback: StateSubscriber): Promise<PlannerState>;
  assignMeal(
    date: string,
    slot: MealSlot,
    mealId: string | null,
  ): Promise<PlannerState>;
  setServings(servings: number): Promise<PlannerState>;
  toggleChecked(key: string): Promise<PlannerState>;
  setProduct(key: string, product: Product): Promise<PlannerState>;
  addGroceryItem(input: NewGroceryItemInput): Promise<PlannerState>;
  deleteGroceryItem(id: string): Promise<PlannerState>;
  addMeal(input: NewMealInput): Promise<PlannerState>;
  deleteMeal(mealId: string): Promise<PlannerState>;
  findStores(latitude: number, longitude: number): Promise<StoreSearchResponse>;
  setStore(store: ContinenteStore | null): Promise<PlannerState>;
  searchProducts(
    query: string,
    dietaryRequirements?: string[],
  ): Promise<ProductSearchResponse>;
  addProductsToCart(items: CartItemInput[]): Promise<CartHandoffResponse>;
}

/** A planned meal, independent of its grocery or prepared-food fulfillment. */
export type MealPlanEntry = { id: string; date: string; mealSlot: MealSlot } & (
  | { type: "recipe"; recipeId: string; servings?: number }
  | {
      type: "prepared";
      provider: "revolution-food";
      providerProductId: string;
      variantId?: string;
      quantity: number;
      meal: PreparedMeal;
    }
  | { type: "dining-out"; note?: string }
  | { type: "leftovers"; sourceEntryId?: string; note?: string }
  | { type: "custom"; name: string }
);
/** Normalized, provider-supplied variant. Labels are never synthesized from fixed dimensions. */
export interface PreparedMealVariant {
  externalId: string;
  label: string;
  price: number;
  grams?: number;
  attributes?: Record<string, string>;
}
/** A meal in the provider's current menu. */
export interface PreparedMeal {
  provider: "revolution-food";
  externalId: string;
  name: string;
  imageUrl?: string;
  priceFrom?: number;
  variants: PreparedMealVariant[];
}
/** Cached menu availability and freshness. */
export interface PreparedMenu {
  available: boolean;
  meals: PreparedMeal[];
  fetchedAt?: number;
  message?: string;
}
/** A quantity of one product and variant for prepared-food fulfillment. */
export interface PreparedMealCartItem {
  productId: string;
  variantId?: string;
  quantity: number;
}
/** Provider capability supplied by the Revolution Food connector. */
export interface PreparedMealProvider {
  getCurrentMenu(refresh?: boolean): Promise<PreparedMenu>;
  getMeal(id: string): Promise<PreparedMeal>;
  getDeliveryOptions(postalCode: string): Promise<DeliveryOptions>;
  getCart(id: string): Promise<PreparedMealCartResult>;
  createCart(
    items: PreparedMealCartItem[],
    delivery: DeliverySelection,
  ): Promise<PreparedMealCartResult>;
}

export interface DeliverySelection {
  city: string;
  postalCode: string;
  windowId: string;
}
export interface DeliveryOptions {
  postalCode: string;
  available: boolean;
  windows: { externalId: string; label: string }[];
  message?: string;
}
export interface PreparedMealCartResult {
  externalCartId: string;
  status: "pending" | "building" | "ready" | "failed";
  checkoutUrl?: string;
  message?: string;
}
