# React Gadget

This is a full React and TypeScript source project that compiles to the two files required by the
Gadget runtime. `src/client` is bundled into `.gadget/dist/client.js`; `src/server` is bundled into
`.gadget/dist/server.js`. Shared RPC contracts live in `src/shared`.

```sh
pnpm install
gadget dev
```

The development command runs Vite in watch mode. The local Gadget bridge sends successful bundle
updates into the real Workshop runtime and reloads its sandboxed preview.

The client uses Vite's application build with a JavaScript entry, enabling full minification
and tree-shaking. Keep the server in library mode so its runtime exports are preserved.
Existing projects can adopt the client configuration from this template without changing
their source layout or watch command.
