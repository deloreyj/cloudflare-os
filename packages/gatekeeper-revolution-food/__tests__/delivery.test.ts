import { afterEach, expect, it, vi } from "vitest";
import {
  normalizePostalCode,
  parseDeliveryOptions,
  populateCart,
} from "../src/delivery";
const label = "Quarta-Feira 09/09 (19h-23h)";
const html = `<select name="shipping_method"><option value="">Escolher</option><option value="flat_rate:82">${label}</option></select>`;
const delivery = {
  city: "Lisboa",
  postalCode: "1495-001",
  windowId: `flat_rate:82|${label}`,
};
afterEach(() => vi.restoreAllMocks());
it("normalizes Portuguese postcodes and includes the date in window identity", () => {
  expect(normalizePostalCode("1495001")).toBe("1495-001");
  expect(() => normalizePostalCode("1495")).toThrow();
  expect(parseDeliveryOptions(html, delivery.postalCode).windows).toEqual([
    { externalId: delivery.windowId, label },
  ]);
  expect(
    parseDeliveryOptions("<p>Unavailable</p>", delivery.postalCode).available,
  ).toBe(false);
});
function provider(existing = 0, selectedWorks = true) {
  const items: { id: number; key: string; quantity: number }[] = existing
    ? [{ id: 81072, key: "a", quantity: existing }]
    : [];
  let postcode = "";
  let selected = false;
  const cart = () =>
    Response.json(
      {
        items,
        shipping_address: { postcode },
        shipping_rates: [
          {
            package_id: 0,
            shipping_rates: [
              { rate_id: "flat_rate:82", name: label, selected },
            ],
          },
        ],
      },
      { headers: { "Cart-Token": "test-session" } },
    );
  return vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input, init) => {
      const url = String(input);
      expect(init?.redirect).toBe("manual");
      if (url.endsWith("admin-post.php"))
        return new Response(null, {
          status: 302,
          headers: {
            location: "/encomendar/",
            "set-cookie": "cp_ok=1; Path=/",
          },
        });
      if (url.endsWith("encomendar/")) {
        expect(
          ((init?.headers ?? {}) as Record<string, string>).Cookie,
        ).toContain("cp_ok=1");
        return new Response(html);
      }
      if (url.endsWith("/cart")) return cart();
      expect(
        ((init?.headers ?? {}) as Record<string, string>)["Cart-Token"],
      ).toBe("test-session");
      const body = JSON.parse(String(init?.body));
      if (url.endsWith("update-customer")) {
        expect(body.shipping_address.city).toBe("Lisboa");
        expect(body.billing_address.city).toBe("Lisboa");
        postcode = body.shipping_address.postcode;
      } else if (url.endsWith("add-item"))
        items.push({ id: body.id, key: "a", quantity: body.quantity });
      else if (url.endsWith("update-item")) items[0].quantity = body.quantity;
      else if (url.endsWith("select-shipping-rate")) selected = selectedWorks;
      else throw new Error("Unexpected request");
      return cart();
    });
}
it("populates and verifies meals, postcode and delivery before returning checkout", async () => {
  provider();
  const checkpoint = vi.fn();
  const result = await populateCart(
    [{ id: "81072", quantity: 2 }],
    delivery,
    undefined,
    checkpoint,
  );
  expect(checkpoint).toHaveBeenCalledWith("test-session");
  expect(result.checkoutUrl).toBe(
    "https://therevolutionfood.pt/finalizar-compra/?session=test-session",
  );
});
it("resumes an anonymous cart without duplicating quantities", async () => {
  const spy = provider(1);
  await populateCart(
    [{ id: "81072", quantity: 2 }],
    delivery,
    "test-session",
    () => {},
  );
  expect(spy.mock.calls.some(([url]) => String(url).endsWith("add-item"))).toBe(
    false,
  );
  expect(
    spy.mock.calls.some(([url]) => String(url).endsWith("update-item")),
  ).toBe(true);
});
it("rejects recycled rate identifiers for a different delivery date before cart mutation", async () => {
  const spy = provider();
  await expect(
    populateCart(
      [{ id: "81072", quantity: 2 }],
      { ...delivery, windowId: "flat_rate:82|Next week" },
      undefined,
      () => {},
    ),
  ).rejects.toThrow("já não está disponível");
  expect(spy.mock.calls.some(([url]) => String(url).includes("/cart"))).toBe(
    false,
  );
});
it("never returns a checkout link when delivery verification fails", async () => {
  provider(0, false);
  await expect(
    populateCart([{ id: "81072", quantity: 2 }], delivery, undefined, () => {}),
  ).rejects.toThrow("confirmar o carrinho");
});
