/** A currently purchasable Revolution Food product variant. */
export interface PreparedMealVariant {
  /** Provider variation ID used when constructing a cart. */
  externalId: string;
  /** Provider's display label, without assuming a fixed option scheme. */
  label: string;
  /** Current price in EUR. */
  price: number;
  /** Provider attributes describing this variant. */
  attributes?: Record<string, string>;
}
/** A normalized prepared meal from the current public menu. */
export interface PreparedMeal {
  /** Fulfillment provider. */
  provider: "revolution-food";
  /** Provider product ID. */
  externalId: string;
  /** Human-readable meal name. */
  name: string;
  /** Sandbox-compatible thumbnail. */
  imageUrl?: string;
  /** Lowest available variant price, in EUR. */
  priceFrom?: number;
  /** Available variants, with exact provider labels. */
  variants: PreparedMealVariant[];
}
/** Public menu and availability. */
export interface PreparedMenu {
  /** Whether a menu could be retrieved. */
  available: boolean;
  /** Current prepared meals. */
  meals: PreparedMeal[];
  /** Time this menu was retrieved, in Unix milliseconds. */
  fetchedAt?: number;
  /** Recoverable availability message. */
  message?: string;
}
/** One prepared-food cart line. */
export interface PreparedMealCartItem {
  /** Parent product ID. */
  productId: string;
  /** Selected variation ID, when the product has variants. */
  variantId?: string;
  /** Positive integer number of meals. */
  quantity: number;
}
/** One currently offered delivery window; its identifier is opaque and may expire. */
export interface DeliveryWindow {
  /** Provider window identifier. */
  externalId: string;
  /** Exact provider date and time label. */
  label: string;
}
/** Delivery choices for a Portuguese postcode. */
export interface DeliveryOptions {
  /** Normalized postcode. */
  postalCode: string;
  /** Whether delivery choices are available. */
  available: boolean;
  /** Currently selectable windows. */
  windows: DeliveryWindow[];
  /** Availability explanation, when relevant. */
  message?: string;
}
/** Delivery selected for this cart. */
export interface DeliverySelection {
  /** Delivery locality required by the provider shipping calculator. */
  city: string;
  /** Portuguese postcode, in 0000-000 form. */
  postalCode: string;
  /** Identifier returned by getDeliveryOptions. */
  windowId: string;
}
/** Progress and result of preparing a cart. */
export interface PreparedMealCartResult {
  /** Opaque identifier for reading this cart's progress. */
  externalCartId: string;
  /** Whether the cart is waiting, being built, ready, or failed. */
  status: "pending" | "building" | "ready" | "failed";
  /** Merchant checkout URL, present only after the complete cart and delivery are verified. */
  checkoutUrl?: string;
  /** Explanation when the cart could not be prepared. */
  message?: string;
}
/** Public menu, postcode-specific delivery options, and prepared grocery carts. */
export interface RevolutionFoodConnector {
  /** Reads the current menu; refresh requests a fresh copy. */
  getCurrentMenu(refresh?: boolean): Promise<PreparedMenu>;
  /** Reads an available meal by its provider product ID. */
  getMeal(id: string): Promise<PreparedMeal>;
  /** Reads the next available delivery windows for a postcode. */
  getDeliveryOptions(postalCode: string): Promise<DeliveryOptions>;
  /** Starts preparing selected meals and delivery. Read getCart until ready. Never places an order. */
  createCart(
    items: PreparedMealCartItem[],
    delivery: DeliverySelection,
  ): Promise<PreparedMealCartResult>;
  /** Reads the progress and checkout URL of a cart created through this connection. */
  getCart(id: string): Promise<PreparedMealCartResult>;
}
