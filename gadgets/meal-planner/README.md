# À Mesa

Mobile-first household meal planning in the existing Delorey OS gadget. React, Kumo UI, Cap'n Web RPC, and Durable Object storage.

## App

- `Plano`, `Refeições`, and `Lista` are the only primary destinations.
- Every day offers an empty Jantar slot; other meals appear on demand. Recipe selection is immediate; existing entries can be changed, moved, or removed.
- Recipes use a text-only library, a minimal editor, and one shared Continente product picker. Unmapped ingredients and optional quantities are supported.
- Grocery requirements include only recipe entries, scale to household servings, normalize compatible units, and retain recipe provenance. Package quantities stay separate from ingredient quantities.
- Manually reviewed package counts persist and are invalidated when the corresponding requirement or product package changes.
- Continente cart construction uses the existing `CONTINENTE_CART` capability. Invalid/missing mappings and incompatible quantities require review. No order is placed by the app.
- Prepared entries have provider product/variant IDs and quantity. They aggregate separately by product plus variant. Their picker, variant/quantity sheet, and cart UI consume normalized data.

## Connections

`CONTINENTE` supplies live catalog search, details, and sandbox-compatible thumbnails. `CONTINENTE_CART` supplies the connected account's cart.

`REVOLUTION_FOOD` supplies the current public menu, exact provider variants, and a validated merchant cart link. The connector is implemented in `cloudflare-os/packages/gatekeeper-revolution-food` and installed in Delorey OS. Menu results have a three-hour server cache, background revalidation, manual refresh, and public HTML fallback. The app consumes normalized data only.

The connector resolves delivery and populates an anonymous merchant cart through its approval queue. The verified checkout handoff includes the selected meals, postcode and delivery window; no order is placed.

## Data preservation

Existing `meal-planner-state` recipes, manual groceries, mappings, and household settings are retained. Legacy plan slots migrate to discriminated entries. Legacy prepared records without provider IDs remain named custom meals; the app never invents purchasable IDs. The first v2 mutation also saves `pre-v2-backup`. Product thumbnails are stored in separate bounded values instead of inflating the primary state document.

The initial source history was imported from `deloreyj/meal-planner` without squashing. Keep runtime-code backups before replacing an installed gadget.

## Development and verification

```sh
# From the monorepo root (Node 24)
pnpm install
pnpm --filter @gadgets/meal-planner build
pnpm --filter @gadgets/meal-planner test
pnpm --filter @gadgets/meal-planner gadget dev

# Explicit publication of the linked gadget only
pnpm --filter @gadgets/meal-planner gadget push
```

Use the repository's Gadget CLI to push built files to the existing gadget. Keep a separate pairing tab so test-page reloads do not break synchronization. The app's links are handled internally because navigating a hash URL from a `srcDoc` sandbox can leave the gadget.

The app stays in the production Gadget sandbox. Family recipe planning, recipe editing, shopping state and persistence use the actual installed backend. Tests cover migration, quantity conversion, package review invalidation, prepared aggregation, and provider normalization.

## Revolution delivery and checkout

The delivery sheet saves a Portuguese postcode and displays exact upcoming provider windows. Meal selection and cart building happen inside À Mesa. The connector queues cart preparation, exposes progress, and returns a checkout link only after verifying meals, quantities, postcode and shipping. The merchant session handoff was verified against the live provider on 5 September 2026; no purchase was made.


### Gadget bundle budget

The client build prunes the standalone Kumo stylesheet using the actual bundled module
graph, including dependency component code. App CSS is retained. Dynamic data/ARIA
selectors, focus/hover/active/disabled states, fonts, animations and custom properties
are kept. `packages/gadget-dev/src/prune-kumo-css.mjs` runs on every build and watch rebuild.

The build fails before writing a client bundle over Workshop's 524,288 UTF-16-unit
file limit, or if it cannot identify exactly one Kumo stylesheet. After updating Kumo,
run `pnpm build`, `pnpm test`, and check dialogs, forms and checkboxes in the sandbox.
September 6 verification: 516,879 UTF-16 units (about 517 kB), with 7,409 units remaining.

The shared build and optional Kumo CSS pruning live in `packages/gadget-dev`. Continente API types resolve through the `@gadgets/gatekeeper-continente/types` workspace export. No sibling checkout is required. OS deployment does not publish this gadget or its blueprint.
