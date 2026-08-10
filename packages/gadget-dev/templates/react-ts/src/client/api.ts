import type { GadgetApi } from "../shared/api";

declare const gadget: GadgetApi;

export const counterApi = {
  load: () => gadget.getCounter(),
  increment: () => gadget.increment(),
  reset: () => gadget.reset(),
};
