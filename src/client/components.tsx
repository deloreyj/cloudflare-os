import {
  useEffect,
  useState,
  useContext,
  createContext,
  type ReactNode,
} from "react";
import { Button } from "./Button";
import { Dialog } from "@cloudflare/kumo/components/dialog";
import { Input } from "@cloudflare/kumo/components/input";
import { X } from "@phosphor-icons/react";
import type {
  Ingredient,
  Product,
  ProductSearchResponse,
  Meal,
  NewMealInput,
  PreparedMeal,
} from "../shared/api";
import { mealPlannerApi as api } from "./api";
import { formatAmount } from "./planner";
export const SheetError = createContext("");
export const euros = (n: number) =>
  n.toLocaleString("pt-PT", { style: "currency", currency: "EUR" });
export function BottomSheet({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const error = useContext(SheetError);
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog className="bottom-sheet" size="lg">
        <header className="sheet-header">
          <Dialog.Title>{title}</Dialog.Title>
          <Button
            variant="ghost"
            shape="square"
            aria-label="Fechar"
            onClick={onClose}
          >
            <X size={20} />
          </Button>
        </header>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {children}
      </Dialog>
    </Dialog.Root>
  );
}
export function ProductRow({
  imageUrl,
  title,
  subtitle,
  price,
  quantity,
  size = "compact",
  onPress,
}: {
  imageUrl?: string;
  title: string;
  subtitle?: string;
  price?: string;
  quantity?: string;
  size?: "selection" | "compact";
  onPress?: () => void;
}) {
  const content = (
    <>
      <span className={`product-image ${size}`}>
        {imageUrl && (
          <img
            src={imageUrl}
            alt=""
            loading="lazy"
            onError={(e) => {
              e.currentTarget.style.visibility = "hidden";
            }}
          />
        )}
      </span>
      <span className="row-copy">
        <span className="row-title">{title}</span>
        {subtitle && <small>{subtitle}</small>}
      </span>
      {(price || quantity) && (
        <span className="row-end">{quantity ?? price}</span>
      )}
    </>
  );
  return onPress ? (
    <button className="product-row" onClick={onPress}>
      {content}
    </button>
  ) : (
    <div className="product-row">{content}</div>
  );
}
export function ProductSearchSheet({
  initial = "",
  onClose,
  onPick,
  allowUnmapped = true,
}: {
  initial?: string;
  onClose: () => void;
  onPick: (name: string, product?: Product) => void;
  allowUnmapped?: boolean;
}) {
  const [query, setQuery] = useState(initial);
  const [result, setResult] = useState<ProductSearchResponse>();
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let active = true;
    setResult(undefined);
    setLoading(!!query.trim());
    const timer = setTimeout(() => {
      if (!query.trim()) return;
      api
        .searchProducts(query)
        .then((r) => {
          if (active) setResult(r);
        })
        .catch(() => {
          if (active)
            setResult({
              available: false,
              products: [],
              message:
                "Não foi possível consultar o Continente. Tente novamente.",
            });
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);
  return (
    <BottomSheet title="Adicionar ingrediente" onClose={onClose}>
      <Input
        autoFocus
        aria-label="Pesquisar no Continente"
        placeholder="Pesquisar…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <h3 className="overline">Continente</h3>
      <div aria-live="polite">
        {loading && <p className="muted">A pesquisar…</p>}
        {result?.message && <p className="muted">{result.message}</p>}
        {!loading && result?.available && !result.products.length && (
          <p className="muted">Não encontrámos produtos.</p>
        )}
      </div>
      {!loading &&
        result?.products.map((p, i) => (
          <ProductRow
            key={p.id ?? i}
            size="selection"
            imageUrl={p.imageUrl}
            title={p.name}
            subtitle={[p.brand, p.packageLabel].filter(Boolean).join(" · ")}
            price={p.price ? euros(p.price.amount) : undefined}
            onPress={() => onPick(p.name, p)}
          />
        ))}
      {allowUnmapped && query.trim() && (
        <button className="text-row" onClick={() => onPick(query.trim())}>
          <span>
            Adicionar apenas “{query.trim()}”
            <small>Sem produto associado</small>
          </span>
        </button>
      )}
    </BottomSheet>
  );
}
export function QuantitySheet({
  name,
  product,
  initial,
  onClose,
  onSave,
}: {
  name: string;
  product?: Product;
  initial?: Ingredient;
  onClose: () => void;
  onSave: (ingredient: Omit<Ingredient, "id">) => void;
}) {
  const [amount, setAmount] = useState(
    initial?.amount ? String(initial.amount) : "",
  );
  const [unit, setUnit] = useState(initial?.unit ?? "g");
  return (
    <BottomSheet title={name} onClose={onClose}>
      {product && (
        <ProductRow
          imageUrl={product.imageUrl}
          title={product.name}
          subtitle={product.packageLabel}
        />
      )}
      <h3>Quantidade para a receita</h3>
      <div className="quantity-fields">
        <Input
          autoFocus
          aria-label="Quantidade para a receita"
          type="number"
          min="0"
          step="any"
          placeholder="Opcional"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <label className="sr-only" htmlFor="ingredient-unit">
          Unidade
        </label>
        <select
          id="ingredient-unit"
          value={unit}
          onChange={(e) => setUnit(e.target.value)}
        >
          {[
            "g",
            "kg",
            "ml",
            "l",
            "un",
            "dentes",
            "colheres",
            "chávenas",
            "emb",
          ].map((u) => (
            <option key={u}>{u}</option>
          ))}
        </select>
      </div>
      <div className="sticky-action">
        <Button
          disabled={
            amount !== "" &&
            (!Number.isFinite(Number(amount)) || Number(amount) <= 0)
          }
          onClick={() =>
            onSave({
              name,
              amount: amount === "" ? 0 : Number(amount),
              unit,
              aisle: initial?.aisle ?? "Outros",
              preferredProduct: product,
            })
          }
        >
          Adicionar
        </Button>
      </div>
    </BottomSheet>
  );
}
export function RecipeEditor({
  recipe,
  servings,
  onClose,
  onSave,
}: {
  recipe?: Meal;
  servings: number;
  onClose: () => void;
  onSave: (input: NewMealInput) => Promise<boolean>;
}) {
  const [name, setName] = useState(recipe?.name ?? "");
  const [ingredients, setIngredients] = useState<Array<Omit<Ingredient, "id">>>(
    recipe?.ingredients ?? [],
  );
  const [instructions, setInstructions] = useState(recipe?.instructions ?? "");
  const [search, setSearch] = useState(false);
  const [chosen, setChosen] = useState<{
    name: string;
    product?: Product;
    index?: number;
    initial?: Ingredient;
  }>();
  const [remapping, setRemapping] = useState<number>();
  const [editing, setEditing] = useState<number>();
  const [saving, setSaving] = useState(false);
  return (
    <BottomSheet
      title={recipe ? "Editar receita" : "Nova receita"}
      onClose={onClose}
    >
      <Input
        label="Nome"
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <h3>Ingredientes</h3>
      {ingredients.map((i, n) => (
        <ProductRow
          key={n}
          title={i.name}
          imageUrl={i.preferredProduct?.imageUrl}
          subtitle={
            i.amount ? `${formatAmount(i.amount)} ${i.unit}` : "A gosto"
          }
          onPress={() => setEditing(n)}
        />
      ))}
      <button className="text-row add-row" onClick={() => setSearch(true)}>
        + Adicionar ingrediente
      </button>
      <details open={instructions ? true : undefined}>
        <summary>Preparação</summary>
        <textarea
          aria-label="Preparação"
          rows={5}
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          placeholder="Instruções (opcional)"
        />
      </details>
      <div className="sticky-action">
        <Button
          disabled={!name.trim() || saving}
          onClick={async () => {
            setSaving(true);
            const ok = await onSave({
              id: recipe?.id,
              name,
              kind: "recipe",
              emoji: "",
              time: 0,
              servings,
              instructions,
              ingredients,
            });
            setSaving(false);
            if (ok) onClose();
          }}
        >
          {saving ? "A guardar…" : "Guardar"}
        </Button>
      </div>
      {search && (
        <ProductSearchSheet
          onClose={() => setSearch(false)}
          onPick={(name, product) => {
            setSearch(false);
            setChosen({ name, product });
          }}
        />
      )}{" "}
      {chosen && (
        <QuantitySheet
          {...chosen}
          onClose={() => setChosen(undefined)}
          onSave={(i) => {
            setIngredients((current) =>
              chosen.index === undefined
                ? [...current, i]
                : current.map((old, n) => (n === chosen.index ? i : old)),
            );
            setChosen(undefined);
          }}
        />
      )}{" "}
      {remapping !== undefined && (
        <ProductSearchSheet
          initial={ingredients[remapping].name}
          allowUnmapped={false}
          onClose={() => setRemapping(undefined)}
          onPick={(_, product) => {
            setIngredients((current) =>
              current.map((i, n) =>
                n === remapping ? { ...i, preferredProduct: product } : i,
              ),
            );
            setRemapping(undefined);
          }}
        />
      )}{" "}
      {editing !== undefined && (
        <BottomSheet
          title={ingredients[editing].name}
          onClose={() => setEditing(undefined)}
        >
          <button
            className="text-row"
            onClick={() => {
              const i = ingredients[editing];
              setChosen({
                name: i.name,
                product: i.preferredProduct,
                index: editing,
                initial: { ...i, id: String(editing) },
              });
              setEditing(undefined);
            }}
          >
            Alterar quantidade
          </button>
          <button
            className="text-row"
            onClick={() => {
              setRemapping(editing);
              setEditing(undefined);
            }}
          >
            Alterar produto
          </button>
          <button
            className="text-row"
            onClick={() => {
              setIngredients(ingredients.filter((_, n) => n !== editing));
              setEditing(undefined);
            }}
          >
            Remover ingrediente
          </button>
        </BottomSheet>
      )}
    </BottomSheet>
  );
}
export function PreparedMealVariantSheet({
  meal,
  initialVariant,
  initialQuantity = 1,
  onClose,
  onSave,
}: {
  meal: PreparedMeal;
  initialVariant?: string;
  initialQuantity?: number;
  onClose: () => void;
  onSave: (variantId: string | undefined, quantity: number) => Promise<boolean>;
}) {
  const [variant, setVariant] = useState(
    initialVariant ??
      (meal.variants.length === 1 ? meal.variants[0].externalId : undefined),
  );
  const [quantity, setQuantity] = useState(initialQuantity);
  const [saving, setSaving] = useState(false);
  return (
    <BottomSheet title={meal.name} onClose={onClose}>
      {meal.imageUrl && (
        <img className="prepared-detail-image" src={meal.imageUrl} alt="" />
      )}
      <div role="radiogroup" aria-label="Opção">
        {meal.variants.map((v) => (
          <label className="variant-row" key={v.externalId}>
            <input
              type="radio"
              name="variant"
              value={v.externalId}
              checked={variant === v.externalId}
              onChange={() => setVariant(v.externalId)}
            />
            <span>{v.label}</span>
            <span>{euros(v.price)}</span>
          </label>
        ))}
      </div>
      <h3>Quantidade</h3>
      <div className="stepper">
        <Button
          variant="secondary"
          aria-label="Diminuir quantidade"
          disabled={quantity <= 1}
          onClick={() => setQuantity(quantity - 1)}
        >
          −
        </Button>
        <output aria-live="polite">{quantity}</output>
        <Button
          variant="secondary"
          aria-label="Aumentar quantidade"
          disabled={quantity >= 99}
          onClick={() => setQuantity(quantity + 1)}
        >
          +
        </Button>
      </div>
      <div className="sticky-action">
        <Button
          disabled={saving || (meal.variants.length > 0 && !variant)}
          onClick={async () => {
            setSaving(true);
            const ok = await onSave(variant, quantity);
            setSaving(false);
            if (ok) onClose();
          }}
        >
          {saving ? "A adicionar…" : "Adicionar ao plano"}
        </Button>
      </div>
    </BottomSheet>
  );
}

export function DeliverySheet({
  saved,
  onSave,
  onClose,
}: {
  saved?: import("../shared/api").DeliverySelection;
  onSave: (
    selection: import("../shared/api").DeliverySelection,
  ) => Promise<boolean>;
  onClose: () => void;
}) {
  const [postalCode, setPostalCode] = useState(saved?.postalCode ?? "");
  const [city, setCity] = useState(saved?.city ?? "");
  const [options, setOptions] =
    useState<import("../shared/api").DeliveryOptions>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function search(code: string, persist = true) {
    setBusy(true);
    setError("");
    setOptions(undefined);
    try {
      const result = await api.getPreparedDeliveryOptions(code);
      if (persist)
        await api.setPreparedDelivery({
          postalCode: result.postalCode,
          city,
          windowId: "",
        });
      setPostalCode(result.postalCode);
      setOptions(result);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Não foi possível consultar entregas.",
      );
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (saved?.postalCode) void search(saved.postalCode, false);
  }, []);
  return (
    <BottomSheet title="Entrega Revolution" onClose={onClose}>
      <div className="delivery-fields">
        <label>
          Código postal
          <Input
            aria-label="Código postal"
            value={postalCode}
            autoComplete="postal-code"
            onChange={(e) => {
              setPostalCode(e.target.value);
              setOptions(undefined);
            }}
          />
        </label>
        <label>
          Localidade
          <Input
            aria-label="Localidade"
            value={city}
            autoComplete="address-level2"
            onChange={(e) => setCity(e.target.value)}
          />
        </label>
        <Button
          type="button"
          disabled={busy}
          onClick={() => void search(postalCode)}
        >
          Ver entregas
        </Button>
      </div>
      {busy && <p role="status">A consultar entregas…</p>}
      {error && <p role="alert">{error}</p>}
      {options?.message && <p>{options.message}</p>}
      {options?.windows.map((window) => (
        <button
          className="text-row"
          key={window.externalId}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            if (
              await onSave({
                postalCode: options.postalCode,
                city,
                windowId: window.externalId,
              })
            )
              onClose();
            setBusy(false);
          }}
        >
          {window.label}
        </button>
      ))}
      <p className="muted">
        O código postal fica guardado para as próximas compras.
      </p>
    </BottomSheet>
  );
}
