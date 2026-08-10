import { useEffect, useState } from "react";
import { ArrowCounterClockwise, Plus } from "@phosphor-icons/react";
import { Badge } from "@cloudflare/kumo/components/badge";
import { Button } from "@cloudflare/kumo/components/button";
import type { CounterSnapshot } from "../shared/api";
import { counterApi } from "./api";

export function App() {
  const [snapshot, setSnapshot] = useState<CounterSnapshot | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    counterApi.load().then(setSnapshot).catch(console.error);
  }, []);

  const update = async (operation: () => Promise<CounterSnapshot>) => {
    setBusy(true);
    try {
      setSnapshot(await operation());
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="app-shell">
      <section className="counter-card">
        <div className="eyebrow">
          <Badge variant="primary">React + Kumo + Vite</Badge>
          <span>Durable Object state</span>
        </div>
        <h1>Local Gadget counter</h1>
        <p className="intro">This interface is authored as normal React and bundled into the Gadget sandbox.</p>
        <div className="count" aria-live="polite">{snapshot?.value ?? "—"}</div>
        <div className="actions">
          <Button disabled={busy} onClick={() => void update(counterApi.increment)}>
            <Plus /> Increment
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => void update(counterApi.reset)}>
            <ArrowCounterClockwise /> Reset
          </Button>
        </div>
        <p className="updated">{snapshot ? `Updated ${new Date(snapshot.updatedAt).toLocaleTimeString()}` : "Loading…"}</p>
      </section>
    </main>
  );
}
