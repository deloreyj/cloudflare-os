import { env, exports } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { afterEach, expect, it, vi } from "vitest";
import product from "./fixtures/tandoori.json";
import variants from "./fixtures/variants.json";
const cache = () =>
  env.TEST_CACHE.get(env.TEST_CACHE.idFromName(crypto.randomUUID()));
afterEach(() => vi.restoreAllMocks());
function mockMenu() {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes("categories?"))
      return Response.json([{ id: 98, slug: "carne-e-peixe" }]);
    if (url.includes("type=variation")) return Response.json(variants);
    if (url.includes("category="))
      return Response.json([{ ...product, images: [] }]);
    throw new Error("Unexpected request");
  });
}
it("persists a normalized menu and reuses it until manual refresh", async () => {
  const spy = mockMenu();
  const stub = cache();
  expect((await stub.getMenu()).meals).toHaveLength(1);
  expect((await stub.getMenu()).meals).toHaveLength(1);
  expect(spy).toHaveBeenCalledTimes(3);
  await stub.getMenu(true);
  expect(spy).toHaveBeenCalledTimes(6);
});
it("serves bounded stale data while revalidating, and rejects expired data on failure", async () => {
  const spy = mockMenu();
  const stub = cache();
  await stub.getMenu();
  await runInDurableObject(stub, (_instance, state) => {
    state.storage.kv.put("menu", {
      ids: ["81069"],
      fetchedAt: Date.now() - 4 * 3600000,
    });
  });
  expect((await stub.getMenu()).available).toBe(true);
  await runInDurableObject(stub, () => {});
  expect(spy.mock.calls.length).toBeGreaterThan(3);
  spy.mockRejectedValue(new Error("Provider unavailable"));
  await runInDurableObject(stub, (_instance, state) => {
    state.storage.kv.put("menu", {
      ids: ["81069"],
      fetchedAt: Date.now() - 25 * 3600000,
    });
  });
  expect(await stub.getMenu(true)).toMatchObject({
    available: false,
    meals: [],
  });
});
it("exposes an opt-in account with no ambient singleton", async () => {
  expect(await exports.RevolutionAccount.describe()).not.toHaveProperty(
    "singleton",
  );
});

it("returns serializable public account capabilities", async () => {
  const account = await exports.GatekeeperVendor.createAccount();
  expect(await account.describe()).not.toHaveProperty("singleton");
  expect(
    (await account.getGatekeeperClassFor("https://therevolutionfood.pt/"))
      .resource.title,
  ).toBe("Revolution Food");
  await account.getVerifier();
});

it("keeps pending carts private and cancels them without provider mutations", async () => {
  const stub = env.TEST_FACET.get(
    env.TEST_FACET.idFromName(crypto.randomUUID()),
  );
  const id = crypto.randomUUID();
  await runInDurableObject(stub, (_instance, state) => {
    state.storage.kv.put(`cart:${id}`, {
      id,
      actionId: 1,
      createdAt: Date.now(),
      status: "pending",
      token: "private",
      checkoutUrl: "private",
      items: [],
      delivery: {},
    });
    state.storage.kv.put("action:1", id);
  });
  const spy = vi.spyOn(globalThis, "fetch");
  expect(await stub.readCart(id)).toEqual({
    externalCartId: id,
    status: "pending",
    checkoutUrl: undefined,
    message: undefined,
  });
  await stub.rejectAction(1);
  expect((await stub.readCart(id)).status).toBe("failed");
  expect(spy).not.toHaveBeenCalled();
});
