// @vitest-environment jsdom
/* eslint-disable react/react-in-jsx-scope */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AccountDescription, VendorDescription } from "@gadgets/workshop-shared/gatekeeper";
import { AccountChooser, type AccountOption } from "./AccountChooser";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const vendorDescription = {
  displayName: "Continente",
  autoProvisionsAccount: true,
} as VendorDescription;

function account(credentialsValid = true): AccountOption {
  return {
    id: 1,
    description: { displayName: "Continente" } as AccountDescription,
    vendorId: "continente",
    vendorDescription,
    supportedResources: [],
    credentialsValid,
  };
}

describe("AccountChooser auto-provisioned accounts", () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;

  afterEach(() => {
    act(() => root?.unmount());
    container?.remove();
    root = undefined;
    container = undefined;
  });

  function render(accounts: AccountOption[]) {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => {
      root!.render(
        <AccountChooser
          accounts={accounts}
          selectedAccountId={accounts[0]?.id ?? null}
          vendorId="continente"
          vendorName="Continente"
          connecting={false}
          reconnectingAccountId={null}
          autoProvisionsAccount
          onSelect={vi.fn<(id: number) => void>()}
          onConnect={vi.fn<() => void>()}
          onReconnect={vi.fn<(id: number) => void>()}
        />,
      );
    });
    return container;
  }

  it("offers enablement when the ambient account does not exist yet", () => {
    expect(render([]).textContent).toContain("Enable Continente");
  });

  it("does not offer another account or generic reconnect once provisioned", () => {
    const rendered = render([account(false)]);
    expect(rendered.textContent).not.toContain("Use another Continente account");
    expect(rendered.textContent).not.toContain("Reconnect");
  });
});
