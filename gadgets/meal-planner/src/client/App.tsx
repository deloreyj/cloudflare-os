import { DeliverySheet } from "./components";
import type { PreparedMealCartResult } from "../shared/api";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  CalendarBlank,
  ListChecks,
  ListBullets,
  DotsThree,
  Plus,
  CaretLeft,
  CaretRight,
} from "@phosphor-icons/react";
import { Button } from "./Button";
import { Input } from "@cloudflare/kumo/components/input";
import { Checkbox } from "@cloudflare/kumo/components/checkbox";
import {
  MEAL_SLOTS,
  type MealSlot,
  type PlannerState,
  type StateSubscriber,
  type MealPlanEntry,
  type Meal,
  type PreparedMeal,
  type PreparedMenu,
  type GroceryItem,
  type CartHandoffResponse,
} from "../shared/api";
import {
  normalize,
  quantitySignature,
  reviewedPackageCount,
  preparedRequirements,
} from "../shared/domain";
import { mealPlannerApi as api } from "./api";
import {
  addDays,
  DAYS,
  formatAmount,
  groceryForWeek,
  isoDate,
  mondayOf,
  weekLabel,
} from "./planner";
import {
  BottomSheet,
  SheetError,
  ProductRow,
  ProductSearchSheet,
  QuantitySheet,
  RecipeEditor,
  PreparedMealVariantSheet,
  euros,
} from "./components";
declare class RpcTarget {}
const slots: Record<MealSlot, string> = {
  breakfast: "Pequeno-almoço",
  lunch: "Almoço",
  dinner: "Jantar",
  other: "Outro",
};
type View = "/plan" | "/meals" | "/shop";
type Picking = { date: string; mealSlot?: MealSlot; id?: string };
function entryName(e: MealPlanEntry, state: PlannerState) {
  return e.type === "recipe"
    ? (state.meals.find((m) => m.id === e.recipeId)?.name ??
        "Receita indisponível")
    : e.type === "prepared"
      ? e.meal.name
      : e.type === "custom"
        ? e.name
        : e.type === "leftovers"
          ? e.note || "Sobras"
          : e.note || "Comer fora";
}
function usePlanner() {
  const [state, setState] = useState<PlannerState>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    class Updates extends RpcTarget implements StateSubscriber {
      update(s: PlannerState) {
        if (active) setState(s);
      }
    }
    const subscriber = new Updates();
    api
      .subscribe(subscriber)
      .then((s) => {
        if (active) {
          setState(s);
          void api.refreshSavedProducts().catch(() => {});
        }
      })
      .catch(() => {
        if (active) setError("Não foi possível ligar ao planeador.");
      });
    return () => {
      active = false;
      const dispose = (Symbol as unknown as { dispose?: symbol }).dispose;
      if (dispose)
        (subscriber as unknown as Record<symbol, (() => void) | undefined>)[
          dispose
        ]?.();
    };
  }, []);
  const run = useCallback(async (op: () => Promise<PlannerState>) => {
    setError("");
    try {
      const s = await op();
      setState((previous) =>
        !previous || s.updatedAt >= previous.updatedAt ? s : previous,
      );
      return true;
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Não foi possível guardar. Tente novamente.",
      );
      return false;
    }
  }, []);
  return { state, error, setError, run };
}
export function App() {
  const { state, error, setError, run } = usePlanner();
  const [view, setView] = useState<View>(() =>
    ["/plan", "/meals", "/shop"].includes(location.hash.slice(1))
      ? (location.hash.slice(1) as View)
      : "/plan",
  );
  const [week, setWeek] = useState(() => mondayOf(new Date()));
  const [day, setDay] = useState(() => isoDate(new Date()));
  const [picker, setPicker] = useState<Picking>();
  const [query, setQuery] = useState("");
  const [mealQuery, setMealQuery] = useState("");
  const [menu, setMenu] = useState<PreparedMenu>();
  const [menuLoading, setMenuLoading] = useState(false);
  const [fullMenu, setFullMenu] = useState(false);
  const [prepared, setPrepared] = useState<PreparedMeal>();
  const [editEntry, setEditEntry] = useState<MealPlanEntry>();
  const [detail, setDetail] = useState<Meal>();
  const [deletingRecipe, setDeletingRecipe] = useState<Meal>();
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [editor, setEditor] = useState<{ recipe?: Meal }>();
  const [settings, setSettings] = useState(false);
  const [mapping, setMapping] = useState<GroceryItem>();
  const [manual, setManual] = useState(false);
  const [manualProduct, setManualProduct] = useState<{
    name: string;
    product?: import("../shared/api").Product;
  }>();
  const [moving, setMoving] = useState<MealPlanEntry>();
  const [moveDate, setMoveDate] = useState("");
  const [moveSlot, setMoveSlot] = useState<MealSlot>("dinner");
  const [custom, setCustom] = useState(false);
  const [customName, setCustomName] = useState("");
  const [checkout, setCheckout] = useState<CartHandoffResponse>();
  const [deliveryOpen, setDeliveryOpen] = useState(false);
  const [preparedCart, setPreparedCart] = useState<PreparedMealCartResult>();
  const [pendingMeal, setPendingMeal] = useState<PreparedMeal>();
  useEffect(() => {
    if (!preparedCart || !["pending", "building"].includes(preparedCart.status))
      return;
    let active = true;
    const timer = setInterval(() => {
      void api
        .getPreparedCart(preparedCart.externalCartId)
        .then((result) => {
          if (active) setPreparedCart(result);
        })
        .catch(() => {
          if (active) {
            setPreparedCart(undefined);
            setError("Não foi possível consultar o carrinho. Tente novamente.");
          }
        });
    }, 1500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [preparedCart?.externalCartId, preparedCart?.status]);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [review, setReview] = useState<GroceryItem>();
  const [packageCount, setPackageCount] = useState("1");
  const [detailActions, setDetailActions] = useState(false);
  const busy = useRef(false);
  const loadMenu = useCallback(async (refresh = false) => {
    setMenuLoading(true);
    try {
      setMenu(await api.getPreparedMenu(refresh));
    } catch {
      setMenu({
        available: false,
        meals: [],
        message: "Não foi possível carregar o menu. Tente novamente.",
      });
    } finally {
      setMenuLoading(false);
    }
  }, []);
  useEffect(() => {
    if (picker?.mealSlot && !menu && !menuLoading) void loadMenu();
  }, [picker, menu, menuLoading, loadMenu]);
  useEffect(() => {
    const handler = () => {
      const route = location.hash.slice(1);
      if (["/plan", "/meals", "/shop"].includes(route)) setView(route as View);
    };
    window.addEventListener("hashchange", handler);
    return () => window.removeEventListener("hashchange", handler);
  }, []);
  if (!state)
    return (
      <main className="app">
        <h1>À Mesa</h1>
        <p role={error ? "alert" : "status"}>{error || "A carregar…"}</p>
      </main>
    );
  const dates = Array.from({ length: 7 }, (_, i) => isoDate(addDays(week, i)));
  const groceries = groceryForWeek(state, week);
  const preparedItems = preparedRequirements(state.entries, dates);
  const recipes = state.meals.filter((m) => m.kind === "recipe");
  const dayEntries = state.entries
    .filter((e) => e.date === day)
    .toSorted(
      (a, b) => MEAL_SLOTS.indexOf(a.mealSlot) - MEAL_SLOTS.indexOf(b.mealSlot),
    );
  const changeWeek = (offset: number) => {
    const next = addDays(week, offset);
    setWeek(next);
    setDay(isoDate(next));
  };
  const openPicker = (p: Picking) => {
    setPicker(p);
    setQuery("");
    setFullMenu(false);
  };
  const add = async (
    value:
      | Omit<
          Extract<MealPlanEntry, { type: "recipe" }>,
          "id" | "date" | "mealSlot"
        >
      | Omit<
          Extract<MealPlanEntry, { type: "prepared" }>,
          "id" | "date" | "mealSlot"
        >
      | { type: "dining-out" }
      | { type: "leftovers" }
      | { type: "custom"; name: string },
  ) => {
    if (!picker?.mealSlot || busy.current) return false;
    busy.current = true;
    try {
      const ok = await run(() =>
        api.saveEntry({
          ...value,
          id: picker.id ?? crypto.randomUUID(),
          date: picker.date,
          mealSlot: picker.mealSlot!,
        } as MealPlanEntry),
      );
      if (ok) {
        setPicker(undefined);
        setCustom(false);
      }
      return ok;
    } finally {
      busy.current = false;
    }
  };
  const checkoutGroceries = async () => {
    setCheckoutBusy(true);
    setError("");
    try {
      const items = new Map<string, number>();
      for (const item of groceries.filter((i) => !i.checked)) {
        const quantity = reviewedPackageCount(item, state);
        if (!item.product?.id || !quantity)
          throw new Error(
            "Escolha os produtos e reveja as quantidades antes de comprar.",
          );
        items.set(
          item.product.id,
          (items.get(item.product.id) ?? 0) + quantity,
        );
      }
      if (items.size > 50)
        throw new Error("O carrinho aceita até 50 produtos de cada vez.");
      setCheckout(
        await api.addProductsToCart(
          [...items].map(([productId, quantity]) => ({ productId, quantity })),
        ),
      );
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Não foi possível criar o carrinho.",
      );
    } finally {
      setCheckoutBusy(false);
    }
  };
  const checkoutPrepared = async () => {
    if (!state?.preparedDelivery?.windowId) {
      setDeliveryOpen(true);
      return;
    }
    setCheckoutBusy(true);
    setError("");
    try {
      setPreparedCart(
        await api.createPreparedCart(
          preparedItems.map((e) => ({
            productId: e.providerProductId,
            variantId: e.variantId,
            quantity: e.quantity,
          })),
        ),
      );
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Não foi possível criar o carrinho.",
      );
    } finally {
      setCheckoutBusy(false);
    }
  };
  const preparedTotal = preparedItems.reduce(
    (sum, e) =>
      sum +
      (e.meal.variants.find((v) => v.externalId === e.variantId)?.price ??
        e.meal.priceFrom ??
        0) *
        e.quantity,
    0,
  );
  return (
    <SheetError.Provider value={error}>
      <main className="app">
        <header className="page-header">
          <h1>
            {view === "/plan"
              ? "Plano"
              : view === "/meals"
                ? "Refeições"
                : "Lista"}
          </h1>
          <div className="header-actions">
            {view === "/plan" && (
              <button className="household" onClick={() => setSettings(true)}>
                {state.servings} pessoas
              </button>
            )}
            {view === "/meals" && (
              <Button
                variant="ghost"
                shape="square"
                aria-label="Adicionar receita"
                onClick={() => setEditor({})}
              >
                <Plus size={22} />
              </Button>
            )}
            <Button
              variant="ghost"
              shape="square"
              aria-label="Mais opções"
              onClick={() => setSettings(true)}
            >
              <DotsThree size={26} />
            </Button>
          </div>
        </header>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {view === "/plan" && (
          <>
            <div className="week-nav">
              <Button
                variant="ghost"
                shape="square"
                aria-label="Semana anterior"
                onClick={() => changeWeek(-7)}
              >
                <CaretLeft />
              </Button>
              <span>{weekLabel(week)}</span>
              <Button
                variant="ghost"
                shape="square"
                aria-label="Semana seguinte"
                onClick={() => changeWeek(7)}
              >
                <CaretRight />
              </Button>
            </div>
            <div className="week-days" aria-label="Dia do plano">
              {dates.map((date, i) => (
                <button
                  key={date}
                  aria-pressed={day === date}
                  aria-label={`${DAYS[i]}, ${addDays(week, i).getDate()}${state.entries.some((e) => e.date === date) ? ", com refeições" : ""}`}
                  onClick={() => setDay(date)}
                  className={day === date ? "selected" : ""}
                >
                  <span>{DAYS[i]}</span>
                  <strong>{addDays(week, i).getDate()}</strong>
                  <span className="day-dot" aria-hidden>
                    {state.entries.some((e) => e.date === date) ? "•" : ""}
                  </span>
                </button>
              ))}
            </div>
            <section className="day-content">
              <h2>
                {new Date(`${day}T12:00:00`).toLocaleDateString("pt-PT", {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                })}
              </h2>

              {dayEntries.map((e) => (
                <button
                  key={e.id}
                  className="meal-entry"
                  onClick={() => setEditEntry(e)}
                >
                  <small>{slots[e.mealSlot]}</small>
                  <span>{entryName(e, state)}</span>
                  {e.type === "prepared" && <small>Revolution Food</small>}
                </button>
              ))}
              {!dayEntries.some((entry) => entry.mealSlot === "dinner") && (
                <section className="dinner-empty" aria-label="Jantar por planear">
                  <div><h3>Jantar</h3><p>O que vamos comer hoje?</p></div>
                  <Button onClick={() => openPicker({ date: day, mealSlot: "dinner" })}>Escolher jantar</Button>
                </section>
              )}
              <button
                className="text-row add-row other-meal"
                onClick={() => openPicker({ date: day })}
              >
                + Planear outra refeição
              </button>
            </section>
          </>
        )}
        {view === "/meals" && (
          <>
            <Input
              aria-label="Pesquisar receitas"
              placeholder="Pesquisar"
              value={mealQuery}
              onChange={(e) => setMealQuery(e.target.value)}
            />
            <section className="recipe-list">
              {!recipes.length && (
                <p className="muted">Ainda não tens receitas.</p>
              )}
              {recipes
                .filter((m) => normalize(m.name).includes(normalize(mealQuery)))
                .map((m) => (
                  <button
                    className="text-row"
                    key={m.id}
                    onClick={() => setDetail(m)}
                  >
                    {m.name}
                  </button>
                ))}
            </section>
          </>
        )}
        {view === "/shop" && (
          <>
            <div className="week-nav">
              <Button
                variant="ghost"
                shape="square"
                aria-label="Semana anterior"
                onClick={() => changeWeek(-7)}
              >
                <CaretLeft />
              </Button>
              <span>{weekLabel(week)}</span>
              <Button
                variant="ghost"
                shape="square"
                aria-label="Semana seguinte"
                onClick={() => changeWeek(7)}
              >
                <CaretRight />
              </Button>
            </div>
            <section className="shopping-section">
              <h2 className="overline">Continente</h2>
              {!groceries.length && (
                <p className="muted">
                  Os ingredientes das receitas planeadas aparecem aqui.
                </p>
              )}
              {groceries.map((i, n) => {
                const count = reviewedPackageCount(i, state);
                return (
                  <div key={i.key}>
                    {(n === 0 || groceries[n - 1].aisle !== i.aisle) && (
                      <h3 className="aisle">{i.aisle}</h3>
                    )}
                    <div
                      className={`shopping-row ${i.checked ? "checked" : ""}`}
                    >
                      <Checkbox
                        aria-label={`Comprado: ${i.name}`}
                        checked={i.checked}
                        onCheckedChange={() =>
                          void run(() => api.toggleChecked(i.key))
                        }
                      />
                      <div className="shopping-product">
                        <ProductRow
                          imageUrl={i.product?.imageUrl}
                          title={i.product?.name ?? i.name}
                          quantity={
                            i.amount
                              ? `${formatAmount(i.amount)} ${i.unit}`
                              : "A gosto"
                          }
                          onPress={() => {
                            setMapping(i);
                          }}
                        />
                        {!i.product?.id ? (
                          <button
                            className="resolve"
                            onClick={() => setMapping(i)}
                          >
                            Produto por escolher · Escolher produto →
                          </button>
                        ) : count === undefined ? (
                          <button
                            className="resolve warning"
                            onClick={() => {
                              setReview(i);
                              setPackageCount("1");
                            }}
                          >
                            Rever quantidade de embalagens
                          </button>
                        ) : (
                          <button
                            className="resolve"
                            onClick={() => {
                              setReview(i);
                              setPackageCount(String(count));
                            }}
                          >
                            {count} emb.
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
              <button
                className="text-row add-row"
                onClick={() => setManual(true)}
              >
                + Adicionar produto
              </button>
              {groceries.some((i) => !i.checked) && (
                <div className="sticky-action">
                  <Button
                    disabled={
                      checkoutBusy ||
                      groceries.some(
                        (i) =>
                          !i.checked &&
                          (!i.product?.id || !reviewedPackageCount(i, state)),
                      )
                    }
                    onClick={() => void checkoutGroceries()}
                  >
                    Comprar no Continente →
                  </Button>
                </div>
              )}
            </section>
            <section className="shopping-section">
              <div className="section-heading">
                <h2 className="overline">Revolution Food</h2>
                {preparedItems.length > 0 && (
                  <span>{euros(preparedTotal)}</span>
                )}
              </div>
              <button
                className="text-row"
                onClick={() => setDeliveryOpen(true)}
              >
                {state.preparedDelivery?.label
                  ? `${state.preparedDelivery.postalCode} · ${state.preparedDelivery.label}`
                  : "Escolher entrega"}
              </button>
              {!preparedItems.length && (
                <p className="muted">
                  Ainda não há refeições Revolution no plano.
                </p>
              )}
              {preparedItems.map((e) => (
                <ProductRow
                  key={`${e.providerProductId}:${e.variantId}`}
                  imageUrl={e.meal.imageUrl}
                  title={e.meal.name}
                  subtitle={`${e.quantity} × ${e.meal.variants.find((v) => v.externalId === e.variantId)?.label ?? "refeição"}`}
                />
              ))}
              {preparedItems.length > 0 && (
                <div className="sticky-action">
                  <Button
                    disabled={checkoutBusy}
                    onClick={() => void checkoutPrepared()}
                  >
                    Comprar na Revolution →
                  </Button>
                </div>
              )}
            </section>
          </>
        )}
        <nav className="bottom-nav" aria-label="Navegação principal">
          {(
            [
              ["/plan", "Plano", CalendarBlank],
              ["/meals", "Refeições", ListBullets],
              ["/shop", "Lista", ListChecks],
            ] as const
          ).map(([route, label, Icon]) => (
            <a
              key={route}
              href={`#${route}`}
              aria-current={view === route ? "page" : undefined}
              onClick={(event) => {
                event.preventDefault();
                setView(route);
              }}
            >
              <Icon size={22} aria-hidden />
              <span>{label}</span>
            </a>
          ))}
        </nav>
        {picker && !picker.mealSlot && (
          <BottomSheet
            title="Adicionar refeição"
            onClose={() => setPicker(undefined)}
          >
            {MEAL_SLOTS.map((s) => (
              <button
                className="text-row"
                key={s}
                onClick={() => setPicker({ ...picker, mealSlot: s })}
              >
                {slots[s]}
              </button>
            ))}
          </BottomSheet>
        )}
        {picker?.mealSlot && !prepared && !custom && !deliveryOpen && (
          <BottomSheet
            title="Escolher refeição"
            onClose={() => setPicker(undefined)}
          >
            <Input
              autoFocus
              aria-label="Pesquisar refeições"
              placeholder="Pesquisar…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <h3 className="overline">Preparadas esta semana</h3>
            <button className="text-row" onClick={() => setDeliveryOpen(true)}>
              {state.preparedDelivery?.label ?? "Escolher entrega"}
            </button>
            {menuLoading && (
              <p role="status" className="muted">
                A carregar…
              </p>
            )}
            {menu?.message && <p className="muted">{menu.message}</p>}
            {menu?.meals
              .filter((m) => normalize(m.name).includes(normalize(query)))
              .slice(0, fullMenu || query ? undefined : 3)
              .map((m) => (
                <ProductRow
                  key={m.externalId}
                  imageUrl={m.imageUrl}
                  title={m.name}
                  size="selection"
                  subtitle="Revolution Food"
                  price={
                    m.priceFrom === undefined
                      ? undefined
                      : `${euros(m.priceFrom)}+`
                  }
                  onPress={() => {
                    if (state.preparedDelivery?.windowId) setPrepared(m);
                    else {
                      setPendingMeal(m);
                      setDeliveryOpen(true);
                    }
                  }}
                />
              ))}
            {!fullMenu && !query && (menu?.meals.length ?? 0) > 3 && (
              <button className="text-row" onClick={() => setFullMenu(true)}>
                Ver menu completo
              </button>
            )}
            <h3 className="overline">As nossas</h3>
            {recipes
              .filter((m) => normalize(m.name).includes(normalize(query)))
              .map((m) => (
                <button
                  className="text-row"
                  key={m.id}
                  onClick={() => void add({ type: "recipe", recipeId: m.id })}
                >
                  {m.name}
                </button>
              ))}
            <h3 className="overline">Outras opções</h3>
            <button
              className="text-row"
              onClick={() => void add({ type: "dining-out" })}
            >
              Comer fora
            </button>
            <button
              className="text-row"
              onClick={() => void add({ type: "leftovers" })}
            >
              Sobras
            </button>
            <button
              className="text-row"
              onClick={() => {
                setCustom(true);
                setCustomName("");
              }}
            >
              Outro…
            </button>
          </BottomSheet>
        )}
        {prepared && picker && (
          <PreparedMealVariantSheet
            meal={prepared}
            initialQuantity={
              editEntry?.type === "prepared" ? editEntry.quantity : 1
            }
            initialVariant={
              editEntry?.type === "prepared" ? editEntry.variantId : undefined
            }
            onClose={() => {
              setPrepared(undefined);
              setEditEntry(undefined);
            }}
            onSave={(variantId, quantity) =>
              add({
                type: "prepared",
                provider: "revolution-food",
                providerProductId: prepared.externalId,
                variantId,
                quantity,
                meal: prepared,
              })
            }
          />
        )}
        {custom && picker && (
          <BottomSheet title="Outra refeição" onClose={() => setCustom(false)}>
            <Input
              label="Nome"
              autoFocus
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
            />
            <div className="sticky-action">
              <Button
                disabled={!customName.trim()}
                onClick={() =>
                  void add({ type: "custom", name: customName.trim() })
                }
              >
                Adicionar ao plano
              </Button>
            </div>
          </BottomSheet>
        )}
        {editEntry && !prepared && (
          <BottomSheet
            title={entryName(editEntry, state)}
            onClose={() => setEditEntry(undefined)}
          >
            {editEntry.type === "prepared" && (
              <button
                className="text-row"
                onClick={() => {
                  setPicker({
                    date: editEntry.date,
                    mealSlot: editEntry.mealSlot,
                    id: editEntry.id,
                  });
                  setPrepared(editEntry.meal);
                }}
              >
                Ver detalhes / Alterar quantidade
              </button>
            )}
            <button
              className="text-row"
              onClick={() => {
                openPicker({
                  date: editEntry.date,
                  mealSlot: editEntry.mealSlot,
                  id: editEntry.id,
                });
                setEditEntry(undefined);
              }}
            >
              Alterar refeição
            </button>
            <button
              className="text-row"
              onClick={() => {
                setMoving(editEntry);
                setMoveDate(editEntry.date);
                setMoveSlot(editEntry.mealSlot);
                setEditEntry(undefined);
              }}
            >
              Mover
            </button>
            <button
              className="text-row danger"
              onClick={async () => {
                if (await run(() => api.removeEntry(editEntry.id)))
                  setEditEntry(undefined);
              }}
            >
              Remover
            </button>
          </BottomSheet>
        )}
        {moving && (
          <BottomSheet
            title={
              state.entries.some((e) => e.id === moving.id)
                ? "Mover refeição"
                : "Adicionar ao plano"
            }
            onClose={() => setMoving(undefined)}
          >
            <Input
              label="Dia"
              type="date"
              value={moveDate}
              onChange={(e) => setMoveDate(e.target.value)}
            />
            <label htmlFor="move-slot">Refeição</label>
            <select
              id="move-slot"
              value={moveSlot}
              onChange={(e) => setMoveSlot(e.target.value as MealSlot)}
            >
              {MEAL_SLOTS.map((s) => (
                <option value={s} key={s}>
                  {slots[s]}
                </option>
              ))}
            </select>
            <div className="sticky-action">
              <Button
                onClick={async () => {
                  if (
                    await run(() =>
                      api.saveEntry({
                        ...moving,
                        date: moveDate,
                        mealSlot: moveSlot,
                      }),
                    )
                  )
                    setMoving(undefined);
                }}
              >
                {state.entries.some((e) => e.id === moving.id)
                  ? "Mover"
                  : "Adicionar ao plano"}
              </Button>
            </div>
          </BottomSheet>
        )}
        {detail && !editor && (
          <BottomSheet
            title={detail.name}
            onClose={() => {
              setDetail(undefined);
              setDetailActions(false);
            }}
          >
            <Button
              variant="ghost"
              aria-label="Opções da receita"
              onClick={() => setDetailActions(!detailActions)}
            >
              <DotsThree />
            </Button>
            {detailActions && (
              <>
              <button
                className="text-row"
                onClick={() => setEditor({ recipe: detail })}
              >
                Editar receita
              </button>
              <button className="text-row" onClick={() => { setDeletingRecipe(detail); setDetail(undefined); setDetailActions(false); }}>
                Eliminar receita
              </button>
              </>
            )}
            <h3>Ingredientes</h3>
            {detail.ingredients.map((i) => (
              <ProductRow
                key={i.id}
                title={i.name}
                imageUrl={i.preferredProduct?.imageUrl}
                subtitle={
                  i.amount ? `${formatAmount(i.amount)} ${i.unit}` : "A gosto"
                }
              />
            ))}
            {detail.instructions && (
              <>
                <h3>Preparação</h3>
                <p className="instructions">{detail.instructions}</p>
              </>
            )}
            <div className="sticky-action">
              <Button
                onClick={() => {
                  setMoving({
                    id: crypto.randomUUID(),
                    type: "recipe",
                    recipeId: detail.id,
                    date: day,
                    mealSlot: "dinner",
                  });
                  setMoveDate(day);
                  setMoveSlot("dinner");
                  setDetail(undefined);
                }}
              >
                Adicionar ao plano
              </Button>
            </div>
          </BottomSheet>
        )}
        {deletingRecipe && (
          <BottomSheet title="Eliminar receita?" onClose={() => { if (!deleteBusy) setDeletingRecipe(undefined); }}>
            <p>Eliminar “{deletingRecipe.name}”? A receita será removida do plano e a lista de compras será recalculada.</p>
            <div className="sticky-action confirm-actions">
              <Button variant="secondary" disabled={deleteBusy} onClick={() => setDeletingRecipe(undefined)}>Cancelar</Button>
              <Button className="delete-action" disabled={deleteBusy} onClick={async () => {
                setDeleteBusy(true);
                const saved = await run(() => api.deleteRecipe(deletingRecipe.id));
                setDeleteBusy(false);
                if (saved) setDeletingRecipe(undefined);
              }}>Eliminar receita</Button>
            </div>
          </BottomSheet>
        )}
        {editor && (
          <RecipeEditor
            recipe={editor.recipe}
            servings={state.servings}
            onClose={() => {
              setEditor(undefined);
              setDetail(undefined);
            }}
            onSave={(input) => run(() => api.saveRecipe(input))}
          />
        )}
        {mapping && (
          <ProductSearchSheet
            initial={mapping.name}
            allowUnmapped={false}
            onClose={() => setMapping(undefined)}
            onPick={async (_, product) => {
              if (
                product &&
                (await run(() => api.setProduct(mapping.key, product)))
              )
                setMapping(undefined);
            }}
          />
        )}
        {manual && (
          <ProductSearchSheet
            onClose={() => setManual(false)}
            onPick={(name, product) => {
              setManual(false);
              setManualProduct({ name, product });
            }}
          />
        )}
        {manualProduct && (
          <QuantitySheet
            {...manualProduct}
            onClose={() => setManualProduct(undefined)}
            onSave={async (i) => {
              const before = new Set(state.manualGroceries.map((g) => g.id));
              let added: string | undefined;
              const ok = await run(async () => {
                const next = await api.addGroceryItem({
                  name: i.name,
                  amount: i.amount || 1,
                  unit: i.unit,
                });
                added = next.manualGroceries.find((g) => !before.has(g.id))?.id;
                return i.preferredProduct && added
                  ? api.setProduct(`manual:${added}`, i.preferredProduct)
                  : next;
              });
              if (ok) setManualProduct(undefined);
            }}
          />
        )}
        {review && (
          <BottomSheet title={review.name} onClose={() => setReview(undefined)}>
            <p>
              {formatAmount(review.amount)} {review.unit} necessários
              {review.product?.packageLabel
                ? ` · ${review.product.packageLabel}`
                : ""}
            </p>
            <Input
              label="Embalagens a comprar"
              type="number"
              min="1"
              max="99"
              step="1"
              value={packageCount}
              onChange={(e) => setPackageCount(e.target.value)}
            />
            <details>
              <summary>Usado em</summary>
              {review.sourceRecipes.map((r) => (
                <p key={r.recipeId}>{r.recipeName}</p>
              ))}
            </details>
            <div className="sticky-action">
              <Button
                disabled={
                  !Number.isInteger(Number(packageCount)) ||
                  Number(packageCount) < 1 ||
                  Number(packageCount) > 99
                }
                onClick={() => {
                  void run(() =>
                    api.setPackageCount(
                      review.key,
                      quantitySignature(review),
                      Number(packageCount),
                    ),
                  ).then((ok) => {
                    if (ok) setReview(undefined);
                  });
                }}
              >
                Guardar quantidade
              </Button>
            </div>
          </BottomSheet>
        )}
        {settings && (
          <BottomSheet title="Opções" onClose={() => setSettings(false)}>
            <label htmlFor="household">Pessoas em casa</label>
            <select
              id="household"
              value={state.servings}
              onChange={(e) => {
                void run(() => api.setServings(Number(e.target.value)));
              }}
            >
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i + 1}>{i + 1}</option>
              ))}
            </select>
            <p className="muted">
              {state.selectedStore?.name ?? "Sem loja Continente selecionada"}
            </p>
            <button
              className="text-row"
              disabled={menuLoading}
              onClick={() => void loadMenu(true)}
            >
              {menuLoading ? "A atualizar…" : "Atualizar menu Revolution"}
            </button>
            {menu?.message && <p role="status">{menu.message}</p>}
          </BottomSheet>
        )}
        {deliveryOpen && (
          <DeliverySheet
            saved={state.preparedDelivery}
            onClose={() => {
              setDeliveryOpen(false);
              setPendingMeal(undefined);
            }}
            onSave={async (selection) => {
              const ok = await run(() => api.setPreparedDelivery(selection));
              if (ok && pendingMeal) setPrepared(pendingMeal);
              return ok;
            }}
          />
        )}
        {preparedCart && (
          <BottomSheet
            title="Carrinho Revolution"
            onClose={() => setPreparedCart(undefined)}
          >
            {preparedCart.status === "ready" && preparedCart.checkoutUrl ? (
              <>
                <p>Refeições e entrega confirmadas.</p>
                <a
                  className="primary-link"
                  href={preparedCart.checkoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Ir para o checkout →
                </a>
              </>
            ) : (
              <p role="status">
                {preparedCart.message ??
                  (preparedCart.status === "pending"
                    ? "A aguardar autorização no Delorey OS…"
                    : preparedCart.status === "building"
                      ? "A preparar refeições e entrega…"
                      : "Não foi possível preparar o carrinho.")}
              </p>
            )}
          </BottomSheet>
        )}
        {checkout && (
          <BottomSheet
            title={
              checkout.available
                ? "Continuar a compra"
                : "Não foi possível preparar o carrinho"
            }
            onClose={() => setCheckout(undefined)}
          >
            {checkout.message && <p role="status">{checkout.message}</p>}
            {checkout.issues.map((i, n) => (
              <p key={n} role="alert">
                Produto {i.productId}:{" "}
                {i.reason === "quantity-adjusted"
                  ? "quantidade ajustada"
                  : "indisponível"}
                . Reveja antes de comprar.
              </p>
            ))}
            {checkout.available && checkout.checkoutUrl && (
              <a
                className="checkout-link"
                href={checkout.checkoutUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Continuar para o carrinho →
              </a>
            )}
          </BottomSheet>
        )}
      </main>
    </SheetError.Provider>
  );
}
