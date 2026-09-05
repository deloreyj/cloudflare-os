import { afterEach, describe, expect, it, vi } from "vitest";
import {
  groupCartItems,
  fetchMenu,
  normalizeProduct,
  parseMealPage,
} from "../src/revolution-api";
import product from "./fixtures/tandoori.json";
import variants from "./fixtures/variants.json";

const meal = normalizeProduct(product, variants);
afterEach(() => vi.restoreAllMocks());
describe("provider normalization", () => {
  it("preserves exact provider labels and converts minor currency units", () => {
    expect(meal.variants).toEqual([
      {
        externalId: "81072",
        label: "Tamanho: 400g Standard",
        price: 8.95,
        attributes: { Tamanho: "400g-standard" },
      },
    ]);
    expect(meal.priceFrom).toBe(8.95);
  });
  it("excludes unavailable variants and variants belonging to other products", () => {
    expect(
      normalizeProduct(
        product,
        variants.map((v) => ({ ...v, is_in_stock: false })),
      ).variants,
    ).toEqual([]);
    expect(meal.variants.some((v) => v.externalId === "145048")).toBe(false);
  });
  it("rejects unexpected currency instead of relabeling it EUR", () => {
    expect(() =>
      normalizeProduct(
        { ...product, prices: { ...product.prices, currency_code: "USD" } },
        [],
      ),
    ).toThrow("Invalid menu price");
  });
  it("reads arbitrary options from the public HTML fallback", () => {
    const values = JSON.stringify([
      {
        variation_id: 7,
        display_price: 9.5,
        is_in_stock: true,
        is_purchasable: true,
        attributes: { attribute_box: "family" },
      },
    ]).replaceAll('"', "&quot;");
    const parsed = parseMealPage(
      `<h1 class="product_title">A &amp; B</h1><form class="variations_form" data-product_id="2" data-product_variations="${values}"><select name="attribute_box"><option value="family">Caixa familiar</option></select></form>`,
    );
    expect(parsed.name).toBe("A & B");
    expect(parsed.variants[0].label).toBe("Caixa familiar");
  });
  it("batches live variation reads and never fetches a cart during validation", async () => {
    const mock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes("categories?"))
          return Response.json([{ id: 98, slug: "carne-e-peixe" }]);
        if (url.includes("type=variation")) return Response.json(variants);
        if (url.includes("category=")) return Response.json([product]);
        throw new Error("Unexpected request");
      });
    const menu = await fetchMenu(false);
    expect(menu).toHaveLength(1);
    groupCartItems(
      [{ productId: "81069", variantId: "81072", quantity: 2 }],
      menu,
    );
    expect(mock).toHaveBeenCalledTimes(3);
    expect(
      mock.mock.calls.every(([, init]) => init?.redirect === "manual"),
    ).toBe(true);
  });
});
describe("cart handoff", () => {
  it("groups duplicate variants before cart creation", () => {
    expect(
      groupCartItems(
        [
          { productId: "81069", variantId: "81072", quantity: 2 },
          { productId: "81069", variantId: "81072", quantity: 2 },
        ],
        [meal],
      ),
    ).toEqual([{ id: "81072", quantity: 4 }]);
  });
  it.each([0, -1, 1.5, 101, NaN])("rejects invalid quantity %s", (quantity) => {
    expect(() =>
      groupCartItems(
        [{ productId: "81069", variantId: "81072", quantity }],
        [meal],
      ),
    ).toThrow();
  });
  it("rejects mismatched, missing and unavailable variants", () => {
    for (const variantId of [undefined, "145048", "999"])
      expect(() =>
        groupCartItems(
          [{ productId: "81069", variantId, quantity: 1 }],
          [meal],
        ),
      ).toThrow();
    expect(() =>
      groupCartItems([{ productId: "999", quantity: 1 }], [meal]),
    ).toThrow();
  });
  it("checks aggregate limits and empty selections", () => {
    expect(() =>
      groupCartItems(
        [
          { productId: "81069", variantId: "81072", quantity: 60 },
          { productId: "81069", variantId: "81072", quantity: 60 },
        ],
        [meal],
      ),
    ).toThrow();
    expect(() => groupCartItems([], [meal])).toThrow();
  });
});
