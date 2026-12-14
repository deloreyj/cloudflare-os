/** Sort order for product search and category browsing. */
export type ProductSort =
  | "relevance"
  | "price-low-to-high"
  | "price-high-to-low"
  | "unit-price-low-to-high"
  | "name-a-to-z"
  | "name-z-to-a";

/** Dietary requirement used to filter product search results. */
export type DietaryRequirement =
  | "vegan"
  | "vegetarian"
  | "gluten-free"
  | "lactose-free"
  | "sugar-free"
  | "organic";

/** The store fields needed to scope catalogue availability and prices. */
export interface ContinenteStoreSelection {
  /** Stable store identifier returned by findStores(). */
  id: string;
  /** Store name. */
  name: string;
  /** City or locality. */
  city: string;
  /** Portuguese postal code. */
  postalCode: string;
  /** Store latitude. */
  latitude: number;
  /** Store longitude. */
  longitude: number;
}

/** Options for searching the Continente product catalog. */
export interface ProductSearchOptions {
  /** Maximum products to return. Defaults to 24 and is capped at 50. */
  limit?: number;
  /** Number of matching products to skip. Defaults to zero. */
  offset?: number;
  /** Result ordering. Defaults to relevance. */
  sort?: ProductSort;
  /** Return products from this brand only. */
  brand?: string;
  /** Minimum product price in euros. */
  minPrice?: number;
  /** Maximum product price in euros. */
  maxPrice?: number;
  /** Return only products satisfying every selected requirement. */
  dietaryRequirements?: DietaryRequirement[];
  /** Scope availability and search results to a store returned by findStores(). */
  store?: ContinenteStoreSelection;
}

/** Options for browsing a product category. */
export interface CategoryBrowseOptions {
  /** Maximum products to return. Defaults to 24 and is capped at 50. */
  limit?: number;
  /** Number of products to skip. Defaults to zero. */
  offset?: number;
  /** Result ordering. Defaults to relevance. */
  sort?: ProductSort;
}

/** A monetary price in euros. */
export interface ProductPrice {
  /** Current numeric price in euros. */
  amount: number;
  /** Currency code. Currently always EUR. */
  currency: "EUR";
  /** Price formatted for display, for example "0,86 €". */
  formatted: string;
  /** Previous price when the product is currently discounted. */
  regularAmount?: number;
  /** End of the current promotion when Continente provides it. */
  promotionEndsAt?: Date;
}

/** A product's price per unit of measurement. */
export interface UnitPrice {
  /** Numeric unit price when it can be extracted reliably. */
  amount?: number;
  /** Unit such as kg, l, or un. */
  unit?: string;
  /** Continente's complete display value. */
  formatted: string;
}

/** Lightweight product information returned by searches and category browsing. */
export interface ProductSummary {
  /** Stable Continente product identifier. */
  id: string;
  /** Product name. */
  name: string;
  /** Product brand, or an empty string when none is supplied. */
  brand: string;
  /** Current product price. */
  price: ProductPrice;
  /** Price per unit when available. */
  unitPrice?: UnitPrice;
  /** Human-readable category name or path. */
  category: string;
  /** Package or product variant description when available. */
  variant?: string;
  /** Product thumbnail URL when available. */
  imageUrl?: string;
}

/** One page of product search or category results. */
export interface ProductPage {
  /** Products in this page. */
  products: ProductSummary[];
  /** Total number of products reported by Continente. */
  total: number;
  /** Offset used for this request. */
  offset: number;
  /** Requested page size. */
  limit: number;
  /** Whether another page may be available after this one. */
  hasMore: boolean;
}

/** A category in Continente's product hierarchy. */
export interface ProductCategory {
  /** Stable Continente category identifier used with browseCategory(). */
  id: string;
  /** Human-readable category name. */
  name: string;
  /** Parent category identifier. Absent for top-level categories. */
  parentId?: string;
}

/** Full category information associated with a product. */
export interface ProductCategoryDetails {
  /** Product's immediate category identifier. */
  id: string;
  /** Product's immediate category name. */
  name: string;
  /** Top-level category identifier. */
  topLevelId: string;
  /** Top-level category name. */
  topLevelName: string;
  /** Human-readable category path when available. */
  path?: string;
}

/** Full information for a Continente product. */
export interface ProductDetails {
  /** Stable Continente product identifier. */
  id: string;
  /** Product name. */
  name: string;
  /** Product brand, or an empty string when none is supplied. */
  brand: string;
  /** Short product description when available. */
  description?: string;
  /** Aggregate customer rating when available. */
  rating?: number;
  /** Whether Continente currently marks the product as available. */
  available: boolean;
  /** Whether Continente currently offers the product online. */
  availableOnline: boolean;
  /** Current product price. */
  price: ProductPrice;
  /** Price per unit when available. */
  unitPrice?: UnitPrice;
  /** Package size or measurement description. */
  packageDescription?: string;
  /** Minimum quantity accepted for an order. */
  minimumOrderQuantity?: number;
  /** Maximum quantity accepted for an order. */
  maximumOrderQuantity?: number;
  /** EAN or barcode when available. */
  ean?: string;
  /** Category information. */
  category: ProductCategoryDetails;
  /** Promotional or informational labels shown for this product. */
  badges: string[];
  /** Product image URLs, ordered from preferred to fallback images. */
  imageUrls: string[];
  /** Continente webpage for this product. */
  url: string;
  /** Whether nutritional information can be requested. */
  nutritionAvailable: boolean;
}

/** Browser-ready bytes for one product image. */
export interface ProductImage {
  /** MIME type for the image bytes, such as image/jpeg or image/png. */
  contentType: string;
  /** Raw image bytes. Convert these to a data URL before assigning them to an image element. */
  data: ArrayBuffer;
}

/** One nutrient value from a product's nutritional table. */
export interface Nutrient {
  /** Nutrient name, for example "Energy" or "Fat". */
  name: string;
  /** Numeric amount. */
  value: number;
  /** Unit associated with the amount. */
  unit: string;
}

/** Ingredient, allergen, origin, and nutritional information for a product. */
export interface NutritionInformation {
  /** Legally regulated product name when supplied. */
  regulatedName?: string;
  /** Ingredient statement. */
  ingredients?: string;
  /** Allergen statement. */
  allergens?: string;
  /** Country or region of origin. */
  countryOfOrigin?: string;
  /** Storage instructions. */
  storageInstructions?: string;
  /** Preparation instructions. */
  preparationInstructions?: string;
  /** Net content as displayed by Continente. */
  netContent?: string;
  /** Net weight as displayed by Continente. */
  netWeight?: string;
  /** Serving size as displayed by Continente. */
  servingSize?: string;
  /** Producer or responsible business name. */
  producerName?: string;
  /** Producer or responsible business address. */
  producerAddress?: string;
  /** Reference-intake statement associated with the nutrient table. */
  referenceIntake?: string;
  /** Nutritional values reported for the product. */
  nutrients: Nutrient[];
}

/** A physical Continente store. */
export interface ContinenteStore extends ContinenteStoreSelection {
  /** Street address. */
  address: string;
  /** Straight-line distance from the requested location, in kilometres. */
  distanceKm: number;
  /** Public phone number when available. */
  phone?: string;
  /** Opening-hours description when available. */
  openingHours?: string;
  /** Whether Continente identifies the location as supporting pickup. */
  supportsPickup: boolean;
  /** Whether Continente identifies the location as a Galp location. */
  isGalpLocation: boolean;
}

/** A currently published Continente flyer or catalogue. */
export interface ContinenteFlyer {
  /** Stable identifier derived from the flyer URL. */
  id: string;
  /** Flyer title. */
  title: string;
  /** Flyer description when available. */
  description?: string;
  /** Continente or iPaper webpage for the flyer. */
  url: string;
  /** Cover image URL when available. */
  imageUrl?: string;
}

/** Capability for reading one Continente product. */
export interface ContinenteProduct {
  /** Get the product's current details, price, and availability. */
  getDetails(): Promise<ProductDetails>;
  /** Get the preferred product image bytes, or null when no image is available. */
  getImage(): Promise<ProductImage | null>;
  /** Get nutritional information, or null when Continente does not publish it. */
  getNutrition(): Promise<NutritionInformation | null>;
}

/** Read-only access to Continente's public product catalogue, stores, and flyers. */
export interface ContinenteCatalog {
  /** Search products by a Portuguese product name or keyword. */
  searchProducts(query: string, options?: ProductSearchOptions): Promise<ProductPage>;
  /** List top-level categories, or direct children when parentId is supplied. */
  listCategories(parentId?: string): Promise<ProductCategory[]>;
  /** Browse products belonging to a category returned by listCategories(). */
  browseCategory(categoryId: string, options?: CategoryBrowseOptions): Promise<ProductPage>;
  /** Get a capability for one product without fetching product data yet. */
  getProduct(productId: string): Promise<ContinenteProduct>;
  /** Find stores near a location. Radius defaults to 10 kilometres and is capped at 100. */
  findStores(
    latitude: number,
    longitude: number,
    radiusKm?: number,
  ): Promise<ContinenteStore[]>;
  /** List the flyers and catalogues currently published by Continente. */
  listFlyers(): Promise<ContinenteFlyer[]>;
}

/** One product and quantity to add to the authenticated Continente cart. */
export interface ContinenteCartItemInput {
  /** Stable numeric Continente product identifier. */
  productId: string;
  /** Number of units to add. */
  quantity: number;
}

/** One line currently represented in the authenticated Continente cart. */
export interface ContinenteCartLine {
  /** Stable Continente product identifier. */
  productId: string;
  /** Current product name. */
  name: string;
  /** Quantity represented by this line. */
  quantity: number;
  /** Current price for one unit. */
  unitPrice: ProductPrice;
  /** Current total for this line. */
  lineTotal: ProductPrice;
}

/** A product that could not be added exactly as requested. */
export interface ContinenteCartIssue {
  /** Product identifier associated with the issue. */
  productId: string;
  /** Quantity requested by the caller. */
  requestedQuantity: number;
  /** Quantity accepted when Continente adjusted the request. */
  acceptedQuantity?: number;
  /** Why the requested quantity was not accepted. */
  reason: "unavailable" | "not-found" | "quantity-adjusted";
}

/** Current authenticated Continente cart contents and checkout destination. */
export interface ContinenteCartSnapshot {
  /** Product lines currently represented in the cart. */
  items: ContinenteCartLine[];
  /** Current cart subtotal. */
  subtotal: ProductPrice;
  /** Store used for cart availability and pricing, when selected. */
  store?: ContinenteStoreSelection;
  /** Official Continente URL where the user can review delivery or pickup and check out. */
  checkoutUrl: string;
}

/** Result of requesting a batch of cart additions. */
export interface ContinenteCartUpdate {
  /** Cart state including the requested additions. */
  cart: ContinenteCartSnapshot;
  /** Products that could not be added exactly as requested. */
  issues: ContinenteCartIssue[];
}

/** Private access to the authenticated user's Continente cart. */
export interface ContinenteCart {
  /** Read the current cart contents, prices, store, and official checkout URL. */
  getSnapshot(): Promise<ContinenteCartSnapshot>;
  /** Add a bounded batch of products, scoped to a store returned by findStores(). */
  addItems(
    items: ContinenteCartItemInput[],
    store: ContinenteStoreSelection,
  ): Promise<ContinenteCartUpdate>;
}
