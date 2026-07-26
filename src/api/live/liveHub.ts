/**
 * In-process registry of live WebSocket subscribers, keyed by tenant. The MQTT source
 * (`mqttSource.ts`) calls `broadcast(tenantId, event)`; the `/ws` route calls `add` on
 * connect and the returned unsubscribe on close. Keying by tenant id is what enforces
 * isolation on the push side: a broadcast only ever reaches that tenant's sockets.
 */

/** Minimal sink so the hub is testable without a real socket (any `{ send }` works). */
export interface LiveClient {
  send(data: string): void;
}

/** Events pushed to clients. `device` is the device external id from the topic. */
export type LiveEvent =
  | { type: 'telemetry'; device: string; time?: string; metrics: Record<string, number | string> }
  | { type: 'alert'; device: string; time?: string; alert: unknown };

export class LiveHub {
  private readonly byTenant = new Map<string, Set<LiveClient>>();

  /** Register a client for a tenant; returns an idempotent unsubscribe. */
  add(tenantId: string, client: LiveClient): () => void {
    let set = this.byTenant.get(tenantId);
    if (!set) {
      set = new Set();
      this.byTenant.set(tenantId, set);
    }
    set.add(client);
    return () => {
      const s = this.byTenant.get(tenantId);
      if (!s) return;
      s.delete(client);
      if (s.size === 0) this.byTenant.delete(tenantId);
    };
  }

  /** Send an event to every client of one tenant. Returns how many got it. */
  broadcast(tenantId: string, event: LiveEvent): number {
    const set = this.byTenant.get(tenantId);
    if (!set || set.size === 0) return 0;
    const data = JSON.stringify(event);
    let delivered = 0;
    for (const client of set) {
      try {
        client.send(data);
        delivered += 1;
      } catch {
        // A broken socket must not stop delivery to the others; close-cleanup removes it.
      }
    }
    return delivered;
  }

  /** Connected client count — total, or for one tenant. */
  count(tenantId?: string): number {
    if (tenantId !== undefined) return this.byTenant.get(tenantId)?.size ?? 0;
    let total = 0;
    for (const set of this.byTenant.values()) total += set.size;
    return total;
  }
}
