import type { ApprovalQueue } from "@gadgets/workshop-shared/gatekeeper";
import { describe, expect, it, vi } from "vitest";
import { ContinenteApi } from "../src/continente-api.js";
import { findAccountIdentity } from "../src/account-identity.js";
import {
  beginContinenteLogin,
  ContinenteProductImpl,
  ContinenteSessionImpl,
} from "../src/continente.js";

const SEARCH_HTML = `
  <div data-gtm-results="2"></div>
  <article data-product-tile-impression='{&quot;id&quot;:&quot;6879912&quot;,&quot;name&quot;:&quot;Leite UHT Meio Gordo&quot;,&quot;price&quot;:0.86,&quot;brand&quot;:&quot;Continente&quot;,&quot;category&quot;:&quot;Laticínios/Leite&quot;}'>
    <img data-src="https://example.com/leite.jpg">
    <div class="pwc-tile--price-secondary">0,86€/lt</div>
  </article>`;

const PRODUCT_RESPONSE = {
  product: {
    id: "6879912",
    productName: "Leite UHT Meio Gordo Continente",
    brand: "Continente",
    shortDescription: "Leite português.",
    rating: 3.9,
    available: true,
    online: true,
    productURL: "https://www.continente.pt/produto/leite-6879912.html",
    measurementNote: "emb. 1 lt",
    minOrderQuantity: 1,
    maxOrderQuantity: 10,
    gtmCategoryPath: "Laticínios e Ovos/Leite/Leite Meio Gordo",
    nutritionalInfoUrlString:
      "https://www.continente.pt/nutrition?pid=6879912&ean=5601312508007" +
      "&supplierid=5600000000403",
    price: { sales: { value: 0.86, currency: "EUR", formatted: "0,86€" }, list: null },
    pricePerUnit: {
      secondaryPrice: { price: "0,86€", value: "0.86", unit: "lt" },
    },
    category: {
      primaryCategoryId: "laticinios-leite-meio-gordo",
      primaryCategoryDisplayName: "Leite Meio Gordo",
      primaryCategoryTopLevelProductCategoryId: "laticinios",
      primaryCategoryTopLevelProductCategoryDisplayName: "Laticínios e Ovos",
    },
    badgeInfo: { general: { title: "Produzido em Portugal" }, promo: null },
    pdpImages: [{ url: "https://example.com/leite-large.jpg" }],
  },
};

const NUTRITION_HTML = `
  <div class="ingredients"><p>Declaração:</p><p class="mb-20">LEITE meio-gordo.</p></div>
  <div class="allergen-statement"><p class="mb-20">Contém leite.</p></div>
  <div class="serving-size"><p class="mb-20">100</p></div>
  <div class="serving-size--uom"><p class="mb-20">ml</p></div>
  <div class="nutrients-table">
    <div class="nutrients-row">
      <div class="nutrients-cell">Nutriente</div>
      <div class="nutrients-cell">Quantidade</div>
      <div class="nutrients-cell">Unidade</div>
    </div>
    <div class="nutrients-row">
      <div class="nutrients-cell">proteínas</div>
      <div class="nutrients-cell">3,4</div>
      <div class="nutrients-cell">g</div>
    </div>
  </div>`;

describe("Continente account identity", () => {
  it("recognizes normalized identifiers in nested login data", () => {
    expect(findAccountIdentity({
      pageDataLayer: { user_data: { user_id: "Customer-123" } },
    })).toBe("userid:customer-123");
  });

  it("recognizes identifiers in JSON-encoded marketing data", () => {
    expect(findAccountIdentity({
      mrktCloudData: JSON.stringify({ mailingUserId: "Mailing-456" }),
    })).toBe("mailinguserid:mailing-456");
  });

  it("does not treat an unrelated generic id as an account identity", () => {
    expect(findAccountIdentity({ product: { id: "6879912" } })).toBeUndefined();
  });
});

describe("Continente account login", () => {
  it("starts a new login relay when an existing account is re-authenticated", async () => {
    let beginLogin = vi.fn(() => "login-nonce");

    await expect(beginContinenteLogin({ beginLogin }, "account-id")).resolves.toEqual({
      url: "/gatekeeper/continente/login?account=account-id&nonce=login-nonce",
    });
    expect(beginLogin).toHaveBeenCalledOnce();
  });
});

describe("ContinenteApi", () => {
  it("invokes the Workers fetch global with its required receiver", async () => {
    let fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(SEARCH_HTML));

    try {
      let api = new ContinenteApi();
      await api.searchProducts("leite", {
        limit: 24,
        offset: 0,
        sort: "relevance",
        brand: "",
        minPrice: 0.01,
        maxPrice: Number.POSITIVE_INFINITY,
        dietaryRequirements: [],
      });
      expect(fetchSpy.mock.contexts[0]).toBe(globalThis);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("maps typed search filters and parses a bounded product page", async () => {
    let requestedUrl: URL | undefined;
    let api = new ContinenteApi(vi.fn(async (input) => {
      requestedUrl = new URL(String(input));
      return new Response(SEARCH_HTML);
    }));

    let result = await api.searchProducts("leite", {
      limit: 24,
      offset: 0,
      sort: "unit-price-low-to-high",
      brand: "Continente",
      minPrice: 0.5,
      maxPrice: 2,
      dietaryRequirements: ["lactose-free"],
    });

    expect(requestedUrl?.searchParams.get("srule")).toBe("price-per-capacity-ascending");
    expect(requestedUrl?.searchParams.get("prefn1")).toBe("brand");
    expect(requestedUrl?.searchParams.get("prefn2")).toBe("food.LactoseFree");
    expect(result).toMatchObject({
      total: 2,
      hasMore: true,
      products: [{
        id: "6879912",
        name: "Leite UHT Meio Gordo",
        price: { amount: 0.86, currency: "EUR" },
        unitPrice: { amount: 0.86, unit: "lt" },
        imageUrl: "https://example.com/leite.jpg",
      }],
    });
  });

  it("sets the storefront context before a store-scoped search", async () => {
    let requests: Array<{ url: URL; init?: RequestInit }> = [];
    let api = new ContinenteApi(vi.fn(async (input, init) => {
      let url = new URL(String(input));
      requests.push({ url, init });
      if (url.pathname === "/") {
        return new Response("home", { headers: { "Set-Cookie": "sid=initial; Path=/" } });
      }
      if (url.pathname.endsWith("Stores-GetCoverageArea")) {
        return Response.json({
          data: { storeId: 463, physicalStoreId: 463, storeID: 463, areaID: 106 },
          error: false,
        }, { headers: { "Set-Cookie": "coverage=oeiras; Path=/" } });
      }
      if (url.pathname.endsWith("Stores-SetStoreContext")) {
        return Response.json({ error: false }, {
          headers: { "Set-Cookie": "context=selected; Path=/" },
        });
      }
      return new Response(SEARCH_HTML);
    }));

    await api.searchProducts("leite", {
      limit: 24,
      offset: 0,
      sort: "relevance",
      brand: "",
      minPrice: 0.01,
      maxPrice: Number.POSITIVE_INFINITY,
      dietaryRequirements: [],
      store: {
        id: "col-463-store",
        name: "Continente Oeiras",
        city: "Oeiras",
        postalCode: "2780-000",
        latitude: 38.706002,
        longitude: -9.301556,
      },
    });

    expect(requests.map(({ url }) => url.pathname.split("/").pop())).toEqual([
      "",
      "Stores-GetCoverageArea",
      "Stores-SetStoreContext",
      "Search-ShowAjax",
    ]);
    expect(new Headers(requests[1].init?.headers).get("Cookie")).toContain("sid=initial");
    let body = requests[2].init?.body as URLSearchParams;
    expect(body.get("ID")).toBe("col-463-store");
    expect(body.get("storePostalCode")).toBe("2780-000");
    let searchCookie = new Headers(requests[3].init?.headers).get("Cookie");
    expect(searchCookie).toContain("sid=initial");
    expect(searchCookie).toContain("coverage=oeiras");
    expect(searchCookie).toContain("context=selected");
  });

  it("falls back to ordinary image attributes and logs the selected candidate", async () => {
    let warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let debug = vi.spyOn(console, "debug").mockImplementation(() => {});
    let api = new ContinenteApi(vi.fn(async () => new Response(`
      <div data-gtm-results="1"></div>
      <article class="product-tile" data-product-tile-impression='{&quot;id&quot;:&quot;123&quot;,&quot;name&quot;:&quot;Arroz&quot;,&quot;price&quot;:1.49}'>
        <picture>
          <source srcset="https://example.com/arroz-large.jpg 2x">
          <img src="https://example.com/arroz.jpg">
        </picture>
      </article>`)));

    try {
      let result = await api.searchProducts("arroz", {
        limit: 24,
        offset: 0,
        sort: "relevance",
        brand: "",
        minPrice: 0.01,
        maxPrice: Number.POSITIVE_INFINITY,
        dietaryRequirements: [],
      });

      expect(result.products[0].imageUrl).toBe("https://example.com/arroz.jpg");
      expect(debug).toHaveBeenCalledWith(expect.objectContaining({
        event: "continente.product.tile.parsed",
        productId: "123",
        imageCandidates: [
          { tag: "img", src: "https://example.com/arroz.jpg" },
          { tag: "source", srcset: "https://example.com/arroz-large.jpg 2x" },
        ],
      }));
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
      debug.mockRestore();
    }
  });

  it("prefers the matching catalog image over an earlier promotional badge", async () => {
    let api = new ContinenteApi(vi.fn(async () => new Response(`
      <div data-gtm-results="1"></div>
      <article data-product-tile-impression='{&quot;id&quot;:&quot;7310431&quot;,&quot;name&quot;:&quot;Fiambre&quot;,&quot;price&quot;:1.79}'>
        <img data-src="https://www.continente.pt/dw/image/Sites-continente-Library/badges/superprice.png">
        <img data-src="https://www.continente.pt/dw/image/Sites-col-master-catalog/7310431-frente.jpg?sw=280&amp;sh=280">
      </article>`)));

    let result = await api.searchProducts("fiambre", {
      limit: 24,
      offset: 0,
      sort: "relevance",
      brand: "",
      minPrice: 0.01,
      maxPrice: Number.POSITIVE_INFINITY,
      dietaryRequirements: [],
    });

    expect(result.products[0].imageUrl).toBe(
      "https://www.continente.pt/dw/image/Sites-col-master-catalog/7310431-frente.jpg?sw=280&sh=280",
    );
  });

  it("normalizes product details and nutritional information", async () => {
    let api = new ContinenteApi(vi.fn(async (input) => {
      let url = new URL(String(input));
      return url.pathname.endsWith("Product-Variation")
        ? Response.json(PRODUCT_RESPONSE)
        : new Response(NUTRITION_HTML);
    }));

    let product = await api.getProduct("6879912");
    let nutrition = await api.getNutrition(product);

    expect(product.details).toMatchObject({
      id: "6879912",
      name: "Leite UHT Meio Gordo Continente",
      ean: "5601312508007",
      nutritionAvailable: true,
      badges: ["Produzido em Portugal"],
      imageUrls: ["https://example.com/leite-large.jpg"],
    });
    expect(nutrition).toMatchObject({
      ingredients: "LEITE meio-gordo.",
      allergens: "Contém leite.",
      servingSize: "100 ml",
      nutrients: [{ name: "proteínas", value: 3.4, unit: "g" }],
    });
  });

  it("parses the current flyer cards", async () => {
    let api = new ContinenteApi(vi.fn(async () => new Response(`
      <article class="ipaper-tile">
        <a class="ipaper-tile--image-link" href="https://folhetos.continente.pt/semanal/">
          <img data-src="/covers/semanal.jpg">
        </a>
        <h2 class="ipaper-tile--title">Folheto semanal</h2>
        <p class="ipaper-tile--description">Preços desta semana</p>
      </article>`)));

    await expect(api.listFlyers()).resolves.toEqual([{
      id: "semanal",
      title: "Folheto semanal",
      description: "Preços desta semana",
      url: "https://folhetos.continente.pt/semanal/",
      imageUrl: "https://www.continente.pt/covers/semanal.jpg",
    }]);
  });
});

describe("ContinenteSessionImpl", () => {
  it("authorizes a search observation before returning results", async () => {
    let authorizeObservation = vi.fn(async () => {});
    let approvalQueue = {
      authorizeObservation,
      dup() { return this; },
      [Symbol.dispose]() {},
    } as unknown as RpcStub<ApprovalQueue>;
    let session = new ContinenteSessionImpl(
      new ContinenteApi(vi.fn(async () => new Response(SEARCH_HTML))),
      approvalQueue,
    );

    await expect(session.searchProducts("leite")).resolves.toMatchObject({ total: 2 });
    expect(authorizeObservation).toHaveBeenCalledOnce();
  });

  it("lists only direct category children and rejects unknown categories", async () => {
    let approvalQueue = {
      authorizeObservation: vi.fn(async () => {}),
      [Symbol.dispose]() {},
    } as unknown as RpcStub<ApprovalQueue>;
    let session = new ContinenteSessionImpl(new ContinenteApi(), approvalQueue);

    let roots = await session.listCategories();
    expect(roots).toContainEqual({ id: "frescos", name: "Frescos" });
    expect(roots.every((category) => category.parentId === undefined)).toBe(true);
    await expect(session.listCategories("missing-category")).rejects.toThrow("Unknown");
  });

  it("rejects invalid inputs before making an upstream request", async () => {
    let fetcher = vi.fn(async () => new Response(SEARCH_HTML));
    let approvalQueue = {
      authorizeObservation: vi.fn(async () => {}),
      [Symbol.dispose]() {},
    } as unknown as RpcStub<ApprovalQueue>;
    let session = new ContinenteSessionImpl(new ContinenteApi(fetcher), approvalQueue);

    await expect(session.searchProducts(" ")).rejects.toThrow("query");
    await expect(session.searchProducts("leite", {
      store: {
        id: "not-a-store",
        name: "Loja",
        city: "Oeiras",
        postalCode: "2780-000",
        latitude: 38.7,
        longitude: -9.3,
      },
    })).rejects.toThrow("store.id");
    await expect(session.findStores(91, 0)).rejects.toThrow("latitude");
    await expect(session.getProduct("not-a-product")).rejects.toThrow("digits");
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("ContinenteProductImpl", () => {
  it("returns authorized product image bytes and content type", async () => {
    let authorizeObservation = vi.fn(async () => {});
    let approvalQueue = {
      authorizeObservation,
      [Symbol.dispose]() {},
    } as unknown as RpcStub<ApprovalQueue>;
    let requestedImageUrl: URL | undefined;
    let api = new ContinenteApi(vi.fn(async (input) => {
      let url = new URL(String(input));
      if (url.pathname.endsWith("Product-Variation")) {
        return Response.json({
          product: {
            ...PRODUCT_RESPONSE.product,
            pdpImages: [{
              url: "https://www.continente.pt/dw/image/catalog/6879912.jpg?sw=2000&sh=2000",
            }],
          },
        });
      }
      requestedImageUrl = url;
      return new Response(new Uint8Array([1, 2, 3]), {
        headers: { "Content-Type": "image/jpeg", "Content-Length": "3" },
      });
    }));
    let product = new ContinenteProductImpl("6879912", api, approvalQueue);

    let image = await product.getImage();

    expect(image?.contentType).toBe("image/jpeg");
    expect([...new Uint8Array(image!.data)]).toEqual([1, 2, 3]);
    expect(requestedImageUrl?.searchParams.get("sw")).toBe("512");
    expect(requestedImageUrl?.searchParams.get("sh")).toBe("512");
    expect(authorizeObservation).toHaveBeenCalledWith({
      title: "Read Continente product image",
      description: "Read the preferred image for one product.",
    });
  });
});
