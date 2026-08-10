export interface CounterSnapshot {
  value: number;
  updatedAt: string;
}

export interface GadgetApi {
  getCounter(): Promise<CounterSnapshot>;
  increment(): Promise<CounterSnapshot>;
  reset(): Promise<CounterSnapshot>;
}
