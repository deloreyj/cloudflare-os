import { RpcTarget, newMessagePortRpcSession, type RpcStub } from "capnweb";
import "./styles.css";

type ConnectionStatus = { connected: boolean; connectedAt?: number };

interface ContinenteAccountManagement extends RpcTarget {
  status(): Promise<ConnectionStatus>;
  beginLogin(): Promise<{ url: string }>;
  disconnect(): Promise<void>;
}

interface ContinenteCartConfigurator extends ContinenteAccountManagement {
  resourceUrl(): Promise<string>;
}

class AccountFrame extends RpcTarget {
  readonly #getCartConfigurator: () => RpcStub<ContinenteCartConfigurator> | null;

  constructor(getCartConfigurator: () => RpcStub<ContinenteCartConfigurator> | null) {
    super();
    this.#getCartConfigurator = getCartConfigurator;
  }

  async collectResourceUrl(): Promise<string> {
    let configurator = this.#getCartConfigurator();
    if (!configurator) throw new Error("The Continente cart is not ready.");
    return configurator.resourceUrl();
  }

  updateViewport(_iframeTop: number, _viewportHeight: number): void {}

  windowResized(): void {}
}

interface HostCapability extends RpcTarget {
  readonly ui?: RpcStub<ContinenteAccountManagement>;
  readonly gatekeeper?: RpcStub<ContinenteCartConfigurator>;
  resize(height: number, layoutHeight: number): void;
  setSelectionReady(ready: boolean): void;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
): HTMLElementTagNameMap[K] {
  let node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

function main(): void {
  let root = document.getElementById("app");
  if (!root) throw new Error("Missing Continente account app root.");
  let cartMode = document.documentElement.dataset.mode === "cart";
  let cartConfigurator: RpcStub<ContinenteCartConfigurator> | null = null;
  let { port1, port2 } = new MessageChannel();
  window.parent.postMessage({ type: "handshake" }, "*", [port2]);
  let host = newMessagePortRpcSession<HostCapability>(
    port1,
    new AccountFrame(() => cartConfigurator),
  );
  let account = cartMode ? host.gatekeeper : host.ui;
  if (!account) throw new Error("Missing Continente account capability.");
  if (cartMode) cartConfigurator = account as RpcStub<ContinenteCartConfigurator>;

  let title = element("h1");
  title.textContent = cartMode ? "Continente Cart" : "Continente";
  let status = element("p", "status");
  let action = element("button", "primary");
  let error = element("p", "error");
  error.hidden = true;
  root.append(title, status, action, error);

  let current: ConnectionStatus = { connected: false };
  let busy = false;
  let authenticating = false;
  let loginWindow: Window | null = null;
  let pollGeneration = 0;

  function render(): void {
    action.disabled = busy;
    if (busy) {
      status.textContent = "Connecting…";
      action.textContent = "Please wait";
      return;
    }
    if (authenticating) {
      status.textContent = "Finish signing in in the Continente window.";
      action.textContent = "Connect Continente";
      return;
    }
    if (current.connected) {
      status.textContent = cartMode
        ? "Connected. Add this cart to continue."
        : "Connected. Your private cart is available to gadgets you choose.";
      action.textContent = "Disconnect";
      if (cartMode) action.hidden = true;
    } else {
      status.textContent = "Connect your account to add groceries and continue checkout on Continente.";
      action.textContent = "Connect Continente";
      action.hidden = false;
    }
  }

  async function refresh(): Promise<void> {
    current = await account.status();
    render();
    if (cartMode) {
      host.setSelectionReady(true);
      host.resize(current.connected ? 150 : 180, current.connected ? 150 : 180);
    }
  }

  function showError(caught: unknown): void {
    error.textContent = caught instanceof Error ? caught.message : String(caught);
    error.hidden = false;
  }

  async function pollConnection(generation: number, attempts = 0): Promise<void> {
    if (generation !== pollGeneration) return;
    try {
      current = await account.status();
      if (current.connected) {
        authenticating = false;
        loginWindow = null;
        render();
        if (cartMode) host.resize(150, 150);
        return;
      }
    } catch (caught) {
      authenticating = false;
      showError(caught);
      render();
      return;
    }
    let popupOpen = loginWindow && !loginWindow.closed;
    if (attempts < 300 && (popupOpen || attempts < 5)) {
      window.setTimeout(() => void pollConnection(generation, attempts + 1), 1_000);
      return;
    }
    authenticating = false;
    loginWindow = null;
    render();
  }

  action.addEventListener("click", async () => {
    error.hidden = true;
    if (current.connected) {
      busy = true;
      render();
      try {
        await account.disconnect();
        current = { connected: false };
      } catch (caught) {
        showError(caught);
      } finally {
        busy = false;
        render();
      }
      return;
    }
    loginWindow = window.open("", "continente-login", "popup,width=480,height=720");
    if (!loginWindow) {
      showError(new Error("Allow pop-ups to sign in to Continente."));
      return;
    }
    busy = true;
    render();
    try {
      let { url } = await account.beginLogin();
      loginWindow.location.href = url;
      busy = false;
      authenticating = true;
      render();
      let generation = ++pollGeneration;
      void pollConnection(generation);
    } catch (caught) {
      loginWindow.close();
      loginWindow = null;
      busy = false;
      showError(caught);
      render();
    }
  });

  refresh().catch(showError);
}

main();
