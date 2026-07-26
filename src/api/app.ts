import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import websocket from '@fastify/websocket';
import { z } from 'zod';
import { verifyPassword } from './auth/password.js';
import { hasRole, type Role } from './auth/rbac.js';
import { signToken, verifyToken, type AuthPrincipal } from './auth/token.js';
import { LiveHub } from './live/liveHub.js';
import type { ApiStore } from './store.js';

// The verified principal is attached to the request by the `authenticate` hook and read by
// downstream handlers — always from the signed token, never from client input.
declare module 'fastify' {
  interface FastifyRequest {
    principal?: AuthPrincipal;
  }
}

export interface AppDeps {
  store: ApiStore;
  jwtSecret: string;
  /** Live-push hub for the WebSocket channel. Shared with the MQTT source in production;
   *  defaults to a fresh hub (fine for the REST-only tests that never touch `/ws`). */
  hub?: LiveHub;
}

const loginBody = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

/**
 * Build the API server. Dependencies are injected (store + signing secret) so tests can run
 * the full HTTP stack via `app.inject()` against an in-memory store — no broker, no DB.
 */
export function buildApp(deps: AppDeps): FastifyInstance {
  const { store, jwtSecret } = deps;
  const hub = deps.hub ?? new LiveHub();
  const app = Fastify({ logger: false });

  /** preHandler: require a valid Bearer token; attach the principal or reply 401. */
  async function authenticate(req: FastifyRequest, reply: FastifyReply): Promise<void> {
    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : null;
    const principal = token ? verifyToken(token, jwtSecret) : null;
    if (!principal) {
      await reply.code(401).send({ error: 'unauthorized' });
      return;
    }
    req.principal = principal;
  }

  /** preHandler factory: require at least `minimum` role (runs after `authenticate`). */
  function requireRole(minimum: Role) {
    return async function (req: FastifyRequest, reply: FastifyReply): Promise<void> {
      if (!req.principal || !hasRole(req.principal.role, minimum)) {
        await reply.code(403).send({ error: 'forbidden' });
      }
    };
  }

  // Reads require any authenticated user; writes (later milestones) will raise this to
  // admin/owner by passing a higher minimum — the gate is already wired.
  const authed = { preHandler: [authenticate, requireRole('viewer')] };

  app.get('/health', async () => ({ status: 'ok' }));

  app.post('/auth/login', async (req, reply) => {
    const parsed = loginBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid request body' });
    }
    const { email, password } = parsed.data;

    const user = await store.getUserByEmail(email);
    // Same response whether the user is missing or the password is wrong: don't leak which
    // emails exist. Still run a verify when possible to keep timing roughly uniform.
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      return reply.code(401).send({ error: 'invalid credentials' });
    }

    const principal: AuthPrincipal = {
      userId: user.id,
      tenantId: user.tenantId,
      role: user.role,
      email: user.email,
    };
    return { token: signToken(principal, jwtSecret), user: principal };
  });

  app.get('/me', authed, async (req) => req.principal);

  app.get('/devices', authed, async (req) => {
    const { tenantId } = req.principal!;
    return { devices: await store.listDevices(tenantId) };
  });

  app.get('/devices/:id', authed, async (req, reply) => {
    const { tenantId } = req.principal!;
    const { id } = req.params as { id: string };
    const device = await store.getDeviceDetail(tenantId, id);
    if (!device) return reply.code(404).send({ error: 'device not found' });
    return device;
  });

  app.get('/templates', authed, async (req) => {
    const { tenantId } = req.principal!;
    return { templates: await store.listTemplates(tenantId) };
  });

  app.get('/alerts', authed, async (req) => {
    const { tenantId } = req.principal!;
    const { limit } = req.query as { limit?: string };
    const parsedLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
    return { alerts: await store.listAlerts(tenantId, parsedLimit) };
  });

  // Live channel: GET /ws?token=<jwt>. Browsers can't set Authorization on a WebSocket, so
  // the token rides in the query string; the connection is scoped to the token's tenant and
  // receives that tenant's telemetry + alert events until it closes. The MQTT source feeds
  // the same `hub` this route subscribes to.
  app.register(websocket);
  app.register(async (scope) => {
    scope.get('/ws', { websocket: true }, (socket, req) => {
      const { token } = req.query as { token?: string };
      const principal = token ? verifyToken(token, jwtSecret) : null;
      if (!principal) {
        socket.close(1008, 'unauthorized');
        return;
      }
      const unsubscribe = hub.add(principal.tenantId, { send: (d) => socket.send(d) });
      socket.on('close', unsubscribe);
      socket.on('error', unsubscribe);
      socket.send(JSON.stringify({ type: 'connected', tenantId: principal.tenantId }));
    });
  });

  return app;
}
