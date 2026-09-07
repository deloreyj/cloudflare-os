import type {
  ProductDetails,
  ProductSummary,
} from "../../../cloudflare-os-release/packages/gatekeeper-continente/src/types";
import type { Product } from "../shared/api";

/** Converts retailer metadata into the app's product model, without guessing variable-weight packages. */
export function normalizeContinenteProduct(
  product: ProductSummary | ProductDetails,
): Product {
  const packageLabel =
    "packageDescription" in product
      ? product.packageDescription
      : "variant" in product
        ? product.variant
        : undefined;
  const size = packageLabel?.match(
    /^(?:emb\.?\s*)?(\d+(?:[.,]\d+)?)\s*(kg|gr?|ml|l|un)\.?$/i,
  );
  return {
    provider: "continente",
    id: product.id,
    name: product.name,
    brand: product.brand,
    price: { amount: product.price.amount, formatted: product.price.formatted },
    packageLabel,
    packageQuantity: size ? Number(size[1].replace(",", ".")) : undefined,
    packageUnit: size
      ? size[2].toLowerCase() === "gr"
        ? "g"
        : size[2].toLowerCase()
      : undefined,
  };
}
