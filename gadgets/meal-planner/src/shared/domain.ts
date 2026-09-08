import type { GroceryItem, MealPlanEntry, PlannerState, Product } from "./api";

export const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-PT")
    .trim()
    .replace(/\s+/g, " ");
const units: Record<string, [string, number]> = {
  kg: ["g", 1000],
  g: ["g", 1],
  l: ["ml", 1000],
  ml: ["ml", 1],
  un: ["un", 1],
  unidade: ["un", 1],
  unidades: ["un", 1],
  emb: ["emb", 1],
  embalagem: ["emb", 1],
};
export function baseQuantity(amount: number, unit: string): [number, string] {
  const [base, factor] = units[normalize(unit)] ?? [normalize(unit), 1];
  return [amount * factor, base];
}
export function packagesRequired(
  amount: number,
  unit: string,
  product?: Product,
): number | undefined {
  if (!product?.id || !Number.isFinite(amount) || amount <= 0) return undefined;
  if (normalize(unit) === "emb") return Math.ceil(amount);
  if (!product.packageQuantity || !product.packageUnit) return undefined;
  const [required, requiredUnit] = baseQuantity(amount, unit);
  const [size, packageUnit] = baseQuantity(
    product.packageQuantity,
    product.packageUnit,
  );
  return requiredUnit === packageUnit && size > 0
    ? Math.ceil(required / size)
    : undefined;
}
export function migrateEntries(
  state: Pick<PlannerState, "plan" | "meals"> & { entries?: MealPlanEntry[] },
): MealPlanEntry[] {
  if (state.entries) return state.entries;
  return Object.entries(state.plan).flatMap(([date, slots]) =>
    Object.entries(slots).flatMap(([mealSlot, recipeId]) => {
      const meal = state.meals.find((m) => m.id === recipeId);
      if (!meal) return [];
      const base = {
        id: `legacy:${date}:${mealSlot}`,
        date,
        mealSlot: mealSlot as MealPlanEntry["mealSlot"],
      };
      if (meal.kind === "recipe")
        return [
          { ...base, type: "recipe", recipeId: meal.id } as MealPlanEntry,
        ];
      if (meal.kind === "eat-out")
        return [
          { ...base, type: "dining-out", note: meal.name } as MealPlanEntry,
        ];
      // A legacy prepared meal has no provider identifiers. Preserve it without inventing purchasable data.
      return [{ ...base, type: "custom", name: meal.name } as MealPlanEntry];
    }),
  );
}
export function groceryRequirements(
  state: PlannerState,
  dates: string[],
): GroceryItem[] {
  const items = new Map<string, GroceryItem>();
  for (const entry of state.entries) {
    if (entry.type !== "recipe" || !dates.includes(entry.date)) continue;
    const recipe = state.meals.find((m) => m.id === entry.recipeId);
    if (!recipe || recipe.kind !== "recipe") continue;
    for (const ingredient of recipe.ingredients) {
      const [amount, unit] = baseQuantity(
        ingredient.amount *
          ((entry.servings ?? state.servings) /
            (recipe.servings || state.servings)),
        ingredient.unit,
      );
      const key = `${normalize(ingredient.name)}|${unit}`;
      const oldKey = `${ingredient.name.toLocaleLowerCase("pt-PT")}|${ingredient.unit}`;
      const product =
        state.products[key] ??
        state.products[oldKey] ??
        ingredient.preferredProduct;
      // Distinct explicit product preferences must not be silently collapsed.
      const mapKey = `${key}|${product?.id ?? ""}`;
      const existing = items.get(mapKey);
      if (existing) {
        existing.amount += amount;
        existing.mealCount++;
        if (!existing.sourceRecipes.some((r) => r.recipeId === recipe.id))
          existing.sourceRecipes.push({
            recipeId: recipe.id,
            recipeName: recipe.name,
          });
      } else
        items.set(mapKey, {
          ...ingredient,
          key: mapKey,
          unit,
          amount,
          product: state.products[mapKey] ?? product,
          mealCount: 1,
          checked: !!state.checked[mapKey],
          sourceRecipes: [{ recipeId: recipe.id, recipeName: recipe.name }],
        });
    }
  }
  for (const item of state.manualGroceries) {
    const key = `manual:${item.id}`;
    items.set(key, {
      ...item,
      key,
      product: state.products[key],
      mealCount: 0,
      sourceRecipes: [],
      manualId: item.id,
      checked: !!state.checked[key],
    });
  }
  return [...items.values()].toSorted(
    (a, b) =>
      a.aisle.localeCompare(b.aisle, "pt-PT") ||
      a.name.localeCompare(b.name, "pt-PT"),
  );
}
export function preparedRequirements(
  entries: MealPlanEntry[],
  dates: string[],
) {
  const items = new Map<string, Extract<MealPlanEntry, { type: "prepared" }>>();
  for (const entry of entries) {
    if (entry.type !== "prepared" || !dates.includes(entry.date)) continue;
    const key = `${entry.providerProductId}:${entry.variantId ?? ""}`;
    const existing = items.get(key);
    if (existing) existing.quantity += entry.quantity;
    else items.set(key, { ...entry });
  }
  return [...items.values()];
}

export function quantitySignature(item: GroceryItem): string {
  return JSON.stringify([
    item.amount,
    item.unit,
    item.product?.id,
    item.product?.packageQuantity,
    item.product?.packageUnit,
  ]);
}
export function reviewedPackageCount(
  item: GroceryItem,
  state: PlannerState,
): number | undefined {
  const override = state.packageCounts?.[item.key];
  return override?.signature === quantitySignature(item)
    ? override.quantity
    : packagesRequired(item.amount, item.unit, item.product);
}

/** Remove the recipe and all plan references so shopping requirements cannot retain it. */
export function removeRecipe(state: PlannerState, id: string): PlannerState {
  return {
    ...state,
    meals: state.meals.filter((meal) => meal.id !== id),
    entries: state.entries.filter((entry) => entry.type !== "recipe" || entry.recipeId !== id),
    plan: Object.fromEntries(Object.entries(state.plan).map(([date, slots]) =>
      [date, Object.fromEntries(Object.entries(slots).filter(([, recipeId]) => recipeId !== id))])),
    checked: Object.fromEntries(Object.entries(state.checked).filter(([key]) => key.startsWith("manual:"))),
  };
}
