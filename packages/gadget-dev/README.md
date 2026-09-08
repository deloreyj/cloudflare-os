# Gadget local development

This package links a normal local directory to a Gadget running in the Workshop's production
runtime. Edit with your usual editor or Codex, inspect server and client logs in your terminal,
and keep the paired Workshop page open for a live preview.

## Quick start

Link this checkout's CLI once:

```sh
pnpm add --global link:/Users/james/code/cloudflare-os/packages/gadget-dev
```

Then use `gadget` directly from any directory:

```sh
gadget init my-gadget --template react-ts
cd my-gadget
pnpm install
gadget dev
```

The global package is linked rather than copied, so edits to `packages/gadget-dev` are available to
the command immediately. Run the global `pnpm add` command again only if this checkout moves.
New projects use the Workshop Vite frontend at `http://localhost:3000` by default; pass
`--workshop URL` when linking to another local or deployed Workshop.

`gadget dev` opens the Workshop's `/local-dev` page. Sign in normally, choose an existing
workspace and Gadget (or create one), then select **Start dev session**. The first synchronization
uses the last common file hash to decide whether to push or pull. If both copies changed, it stops
instead of overwriting either side.

## Commands

- `gadget init [directory] [--template vanilla|react-ts] [--workshop URL]` scaffolds a project.
- `gadget link [--no-open]` records the selected workspace and Gadget without continuously syncing.
- `gadget dev [--no-open]` synchronizes files, streams logs, and shows a live preview.
- `gadget pull [--no-open]` replaces local source files with the Workshop copy.
- `gadget push [--no-open]` replaces Workshop source files with the local copy.

The `react-ts` template includes React, TypeScript, Kumo, Vite, shared client/server RPC types, and
a small data-access layer. Source is organized under `src/client`, `src/server`, and `src/shared`.
Vite bundles it to `.gadget/dist/client.js` and `.gadget/dist/server.js`, injecting CSS into the
client bundle so it works under the Gadget iframe's network-free content security policy.

The generated `gadget.json` stores the Workshop URL and, after pairing, the workspace and Gadget
IDs. Compiled projects also declare their build command, watch command, output directory, and
required files. `gadget dev` supervises the watch command and synchronizes only the generated
runtime files. Commit the manifest with the source. `.gadget/` contains build and synchronization
state and is ignored by Git.

## Security model

The CLI never receives Workshop credentials. It listens on an ephemeral `127.0.0.1` WebSocket
port, generates a one-use random pairing nonce, and opens an authenticated Workshop page. That
page uses the existing capability-based Workshop API and bridges only Gadget source files and
console events to the local process. Callback URLs are restricted to `localhost` and
`127.0.0.1`.

## Git-backed Workshop synchronization

Local file writes now use a dedicated human-only chat named “Local Gadget development”. The bridge
submits changes pinned to the last fetched commit and accepts them through the standard Workshop
merge API. It stops on a stale merge or an uncertain write instead of automatically recomposing
and retrying. Review that chat before reconnecting after a failure. Remote committed changes
continue to flow back to the CLI through the workpiece subscription.

## Current boundaries

- Keep the paired browser page open while `gadget dev` is running.
- Gadget files are synchronized as UTF-8 text.
- Vite runs incremental production builds followed by a sandbox preview reload. React Fast Refresh
  is intentionally not injected because the real Gadget iframe cannot connect to a Vite server.
- For compiled projects, `gadget pull` retrieves the Workshop's generated runtime files into the
  configured output directory; it cannot reconstruct the original TypeScript or React source.
- Server log subscriptions are workspace-wide in the current Workshop API; the terminal labels
  server and preview-client events, but cannot yet attribute every server event to one Gadget.
- Gadget RPC calls are not HTTP requests, so browser network tools do not expose them as ordinary
  fetch traffic. Local source access, terminal logs, and live preview cover the primary edit/debug
  loop; an RPC inspector can be added separately.

## Shared builds for workspace gadgets

Applications under `gadgets/*` can depend on `@gadgets/dev` with `workspace:*`.
Export the two configurations from their `vite.config.mjs`:

```js
import { createGadgetBuild } from '@gadgets/dev/vite';
export const { clientConfig, serverConfig } = createGadgetBuild({
  root: import.meta.dirname,
  pruneCss: true, // opt in only when bundling Kumo standalone CSS
});
```

Run `gadget-build` for a build or `gadget-build --watch` for rebuilds. It produces
`.gadget/dist/client.js` and `server.js`; the client is an application build and
server exports are retained. Both outputs enforce the Workshop's 524,288 UTF-16
code-unit limit. Optional Kumo pruning scans bundled dependencies and preserves
interaction states; it never prunes application CSS.

The existing `gadget dev` command starts the configured watcher, pairs with the
Workshop, syncs compiled files, streams logs, and opens the sandbox preview.
Uncompiled source stays in Git. `gadget pull` retrieves runtime files into the
configured output directory, not into the TypeScript source tree.

Builds and tests never publish anything. `gadget push` explicitly updates only the
linked gadget. Updating an existing blueprint remains a separate Workshop action.
Standalone templates remain self-contained; they do not require this private
workspace package to be available from a public registry.
