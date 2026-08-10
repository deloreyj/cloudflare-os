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
