import { type GroceryItem, type Meal, type PlannerState } from "../shared/api";

import { groceryRequirements } from "../shared/domain";

export const DAYS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

export function mondayOf(date: Date): Date {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  result.setDate(result.getDate() - ((result.getDay() + 6) % 7));
  return result;
}

export function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

export function isoDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function weekLabel(start: Date): string {
  const end = addDays(start, 6);
  const months = [
    "jan",
    "fev",
    "mar",
    "abr",
    "mai",
    "jun",
    "jul",
    "ago",
    "set",
    "out",
    "nov",
    "dez",
  ];
  return `${start.getDate()} ${months[start.getMonth()]} – ${end.getDate()} ${months[end.getMonth()]}`;
}

export function mealById(meals: Meal[], id?: string): Meal | undefined {
  return meals.find((meal) => meal.id === id);
}

export function groceryForWeek(
  state: PlannerState,
  weekStart: Date,
): GroceryItem[] {
  return groceryRequirements(
    state,
    Array.from({ length: 7 }, (_, day) => isoDate(addDays(weekStart, day))),
  );
}

export function formatAmount(amount: number): string {
  return Number.isInteger(amount)
    ? String(amount)
    : amount.toLocaleString("pt-PT", { maximumFractionDigits: 1 });
}
