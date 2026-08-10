import { DurableObject } from "cloudflare:workers";
import type { CounterSnapshot, GadgetApi } from "../shared/api";

const COUNTER_KEY = "counter";

export class Gadget extends DurableObject implements GadgetApi {
  private async snapshot(): Promise<CounterSnapshot> {
    return {
      value: await this.ctx.storage.get<number>(COUNTER_KEY) ?? 0,
      updatedAt: new Date().toISOString(),
    };
  }

  getCounter(): Promise<CounterSnapshot> {
    return this.snapshot();
  }

  async increment(): Promise<CounterSnapshot> {
    const value = await this.ctx.storage.get<number>(COUNTER_KEY) ?? 0;
    await this.ctx.storage.put(COUNTER_KEY, value + 1);
    console.log("Counter incremented", value + 1);
    return this.snapshot();
  }

  async reset(): Promise<CounterSnapshot> {
    await this.ctx.storage.put(COUNTER_KEY, 0);
    console.log("Counter reset");
    return this.snapshot();
  }
}
