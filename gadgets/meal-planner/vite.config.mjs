import { createGadgetBuild } from "@gadgets/dev/vite";

export const { clientConfig, serverConfig } = createGadgetBuild({
  root: import.meta.dirname,
  pruneCss: true,
});

/** Vite+ task discovery uses this default; gadget-build uses the named configs. */
export default {};
