import test from "node:test";
import assert from "node:assert/strict";
import {
  baseQuantity,
  groceryRequirements,
  migrateEntries,
  normalize,
  packagesRequired,
  preparedRequirements,
} from "../src/shared/domain.ts";
const recipe = {
  id: "r1",
  name: "Iogurte com fruta",
  kind: "recipe",
  servings: 4,
  ingredients: [
    {
      id: "i1",
      name: "Iogurte",
      amount: 200,
      unit: "g",
      aisle: "Laticínios",
      preferredProduct: {
        id: "p1",
        name: "Iogurte grego",
        packageQuantity: 500,
        packageUnit: "g",
      },
    },
  ],
};
const state = (entries) => ({
  entries,
  meals: [recipe],
  plan: {},
  products: {},
  checked: {},
  manualGroceries: [],
  servings: 4,
});
const entry = (id, date = "2026-09-05") => ({
  id,
  type: "recipe",
  recipeId: "r1",
  date,
  mealSlot: "dinner",
});
test("accent-insensitive recipe recognition", () =>
  assert.equal(normalize("  SALMÃO À Brás "), "salmao a bras"));
test("compatible units and package rounding", () => {
  assert.equal(
    packagesRequired(650, "g", {
      id: "p",
      packageQuantity: 500,
      packageUnit: "g",
    }),
    2,
  );
  assert.equal(
    packagesRequired(0.65, "kg", {
      id: "p",
      packageQuantity: 500,
      packageUnit: "g",
    }),
    2,
  );
  assert.deepEqual(baseQuantity(1.5, "l"), [1500, "ml"]);
});
test("incompatible, absent, and invalid quantities require review", () => {
  for (const [amount, unit] of [
    [2, "dentes"],
    [2, "un"],
    [NaN, "g"],
    [0, "g"],
    [-1, "g"],
  ])
    assert.equal(
      packagesRequired(amount, unit, {
        id: "p",
        packageQuantity: 500,
        packageUnit: "g",
      }),
      undefined,
    );
  assert.equal(packagesRequired(2, "g", { id: "p" }), undefined);
});
test("weekly recipe quantities scale but never include prepared meals or other weeks", () => {
  const s = state([
    entry("1"),
    entry("2"),
    entry("3", "2026-09-15"),
    { id: "p", type: "prepared", date: "2026-09-05", quantity: 2 },
  ]);
  s.servings = 6;
  const result = groceryRequirements(s, ["2026-09-05"]);
  assert.equal(result.length, 1);
  assert.equal(result[0].amount, 600);
  assert.equal(result[0].product.packageQuantity, 500);
  assert.equal(result[0].sourceRecipes.length, 1);
  assert.equal(
    packagesRequired(result[0].amount, result[0].unit, result[0].product),
    2,
  );
});
test("equivalent mass units consolidate without merging incompatible units or product preferences", () => {
  const s = state([entry("1")]);
  s.meals = [
    {
      ...recipe,
      ingredients: [
        ...recipe.ingredients,
        {
          ...recipe.ingredients[0],
          id: "i2",
          name: "IOGURTE",
          amount: 0.3,
          unit: "kg",
        },
        { ...recipe.ingredients[0], id: "i3", amount: 2, unit: "un" },
      ],
    },
  ];
  const result = groceryRequirements(s, ["2026-09-05"]);
  assert.equal(result.length, 2);
  assert.equal(result.find((i) => i.unit === "g").amount, 500);
});
test("migration preserves recipe, dining out, and unmapped legacy prepared entries", () => {
  const s = {
    plan: {
      "2026-09-05": { lunch: "r1", dinner: "p1" },
      "2026-09-06": { dinner: "o1" },
    },
    meals: [
      recipe,
      { id: "p1", name: "Old prepared meal", kind: "prepared" },
      { id: "o1", name: "Family dinner out", kind: "eat-out" },
    ],
  };
  const entries = migrateEntries(s);
  assert.deepEqual(
    entries.map((e) => e.type),
    ["recipe", "custom", "dining-out"],
  );
  assert.equal(entries[1].name, "Old prepared meal");
  assert.deepEqual(migrateEntries({ ...s, entries: [] }), []);
});
test("prepared aggregation uses product and variant and leaves source entries untouched", () => {
  const a = {
    id: "1",
    date: "2026-09-05",
    type: "prepared",
    providerProductId: "p",
    variantId: "v1",
    quantity: 2,
  };
  const items = [
    a,
    { ...a, id: "2", quantity: 3 },
    { ...a, id: "3", variantId: "v2" },
    { ...a, id: "4", date: "2026-09-12" },
  ];
  const result = preparedRequirements(items, ["2026-09-05"]);
  assert.deepEqual(
    result.map((e) => e.quantity),
    [5, 2],
  );
  assert.equal(a.quantity, 2);
});
test("a shopping override does not change the amount required by recipes", () => {
  const s = state([entry("1")]);
  let rows = groceryRequirements(s, ["2026-09-05"]);
  s.products[rows[0].key] = {
    id: "new",
    name: "New product",
    packageQuantity: 1000,
    packageUnit: "g",
  };
  rows = groceryRequirements(s, ["2026-09-05"]);
  assert.equal(rows[0].amount, 200);
  assert.equal(rows[0].product.id, "new");
});

test("reviewed package counts survive reload but become invalid after requirements change", async () => {
  const { quantitySignature, reviewedPackageCount } =
    await import("../src/shared/domain.ts");
  const s = state([entry("1")]);
  const item = groceryRequirements(s, ["2026-09-05"])[0];
  s.packageCounts = {
    [item.key]: { signature: quantitySignature(item), quantity: 3 },
  };
  assert.equal(reviewedPackageCount(item, structuredClone(s)), 3);
  assert.equal(reviewedPackageCount({ ...item, amount: 650 }, s), 2);
});

test("retailer normalization separates fixed packages from variable weights", async () => {
  const { normalizeContinenteProduct } =
    await import("../src/server/continente.ts");
  const p = {
    id: "p",
    name: "Iogurte",
    brand: "Continente",
    price: { amount: 2.25, formatted: "2,25 €" },
  };
  assert.equal(
    normalizeContinenteProduct({ ...p, packageDescription: "emb. 500 g" })
      .packageQuantity,
    500,
  );
  assert.equal(
    normalizeContinenteProduct({ ...p, packageDescription: "aprox. 1,3 kg" })
      .packageQuantity,
    undefined,
  );
  assert.equal(
    normalizeContinenteProduct({ ...p, packageDescription: "2 x 125 g" })
      .packageQuantity,
    undefined,
  );
  assert.equal(
    normalizeContinenteProduct({ ...p, packageDescription: "0,5 kg" })
      .packageQuantity,
    0.5,
  );
});

test("deleting a recipe clears current and legacy plan references without touching other meals", async () => {
  const { removeRecipe } = await import("../src/shared/domain.ts");
  const before = state([entry("dinner"), { id: "out", type: "dining-out", date: "2026-09-05", mealSlot: "lunch", name: "Restaurante" }]);
  before.plan = { "2026-09-05": { dinner: "r1", lunch: "other" } };
  before.checked = { "manual:milk": true, "recipe:old": true };
  const after = removeRecipe(before, "r1");
  assert.deepEqual(after.meals, []);
  assert.deepEqual(after.entries.map(e => e.id), ["out"]);
  assert.deepEqual(after.plan, { "2026-09-05": { lunch: "other" } });
  assert.deepEqual(after.checked, { "manual:milk": true });
  assert.equal(before.meals.length, 1);
  assert.deepEqual(removeRecipe(after, "r1"), after);
});
