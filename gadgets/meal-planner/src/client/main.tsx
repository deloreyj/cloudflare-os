import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import kumoCss from "@cloudflare/kumo/styles/standalone?inline";
import appCss from "./styles.css?inline";
import { App } from "./App";

const style = document.createElement("style");
style.textContent = `${kumoCss}\n${appCss}`;
document.head.appendChild(style);

const root = document.createElement("div");
root.id = "root";
document.body.appendChild(root);

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
