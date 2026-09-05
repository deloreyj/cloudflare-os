# Revolution Food connector

Public prepared-meal menu and merchant-owned cart handoff for À Mesa. Connect the resource `https://therevolutionfood.pt/` as `REVOLUTION_FOOD`. The account needs no credentials and does not expose an ambient singleton.

The approved API is in `src/types.d.ts`. UI consumers receive normalized meals and exact provider variant labels/prices. WooCommerce shapes and URL mechanics stay in `revolution-api.ts`.

## Menu

The Store API is preferred. Current meal categories are located by provider slugs, then products and variants are batch-read. Public category/product HTML is the fallback. Requests use the fixed provider host, reject redirects, time out, and bound response sizes. Product images become bounded data URLs for the Gadget sandbox.

A shared SQLite Durable Object stores normalized records individually. The cache has a three-hour TTL, stale-while-revalidate up to 24 hours, single-flight refresh, and a manual refresh argument. An expired menu is not returned if refresh fails.

## Cart boundary

`getDeliveryOptions(postalCode)` submits the merchant's public `fpostcode` form in an isolated anonymous session and returns exact upcoming shipping labels. Window IDs include the label/date, so reused shipping-rate IDs cannot silently select another week. The provider requires a locality to calculate shipping; delivery selections include `city`. À Mesa saves the postcode, locality and chosen window in its household state.

`createCart(items, delivery)` validates current meals and delivery availability, then submits the cart-preparation action to the normal approval queue. `getCart(id)` exposes pending/building/ready/failed status. Only `applyAction` populates the merchant cart. The optional “Prepare Revolution Food carts” rule can authorize future cart preparation; it never authorizes ordering or payment.

`delivery.ts` encapsulates the `fpostcode` and `fshipping` forms, private cookies, Store API Cart-Token, customer postcode, item aggregation, and shipping-rate selection. A token checkpoint makes retries set exact quantities instead of duplicating additions. Before returning a checkout link, the connector verifies every item and quantity, the postcode, and the selected shipping rate. Records expire after six hours, with lazy cleanup on use (facets cannot set alarms), and tokens are never logged or returned separately.

The verified merchant handoff is `/finalizar-compra/?session=<anonymous Cart-Token>`. Revolution's WooCommerce session handler clones this prepared guest cart into the destination browser session. Live testing on 5 September 2026 verified two 400g Standard Tandoori meals and the selected Wednesday delivery in a fresh browser checkout. No order or payment was placed. No browser credentials are collected. Provider reads are authorized observations; cart mutation remains behind approval.

## Development

Use `pnpm build`, `pnpm test`, and the repository linter. The tests run in Workers and cover normalization, fallback parsing, cart validation, caching, expiry, and capability serialization. `pnpm deploy` builds the configurator before Wrangler deployment. The credential-free `deploy-inputs.json` allows installation without OAuth app secrets.

Backend service bindings are discovered dynamically. For this installation, `delorey-os-backend` binds `GATEKEEPER_REVOLUTION_FOOD` to `delorey-os-revolution-food`, entrypoint `GatekeeperVendor`. No router binding is needed: the connector provides RPC configuration and sends checkout directly to the merchant.

End-to-end verification: deployed connector `c7919001-3ba5-46e6-a5a9-7c78df2230d2`, À Mesa saved 1495-001 / Lisboa, displayed 9 September 19h–23h and 10 September 10h–14h, then automatically prepared two Tandoori 400g Standard meals. The actual in-app checkout link opened Revolution with both meals, Wednesday shipping (€4.50), and total €22.40. No order/payment was submitted. Temporary plan selections were removed; saved postcode/locality retained.
