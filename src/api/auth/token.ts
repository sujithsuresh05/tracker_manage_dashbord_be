import jwt from 'jsonwebtoken';
import type { Role } from './rbac.js';

/**
 * The authenticated principal carried in the JWT and attached to every request.
 * `tenantId` is the linchpin of tenant isolation: routes scope every query to it,
 * and it comes from the signed token, never from client-supplied input.
 */
export interface AuthPrincipal {
  userId: string;
  tenantId: string;
  role: Role;
  email: string;
}

const DEFAULT_TTL = '12h';

/** Sign a principal into a JWT. The secret comes from JWT_SECRET (see api/index.ts). */
export function signToken(
  principal: AuthPrincipal,
  secret: string,
  expiresIn: string = DEFAULT_TTL,
): string {
  return jwt.sign(principal, secret, { expiresIn: expiresIn as jwt.SignOptions['expiresIn'] });
}

/**
 * Verify and decode a JWT back into a principal. Returns null on any failure (bad
 * signature, expiry, malformed claims) so callers respond 401 without try/catch noise.
 */
export function verifyToken(token: string, secret: string): AuthPrincipal | null {
  try {
    const decoded = jwt.verify(token, secret);
    if (typeof decoded !== 'object' || decoded === null) return null;
    const { userId, tenantId, role, email } = decoded as Record<string, unknown>;
    if (
      typeof userId !== 'string' ||
      typeof tenantId !== 'string' ||
      typeof email !== 'string' ||
      (role !== 'owner' && role !== 'admin' && role !== 'viewer')
    ) {
      return null;
    }
    return { userId, tenantId, role, email };
  } catch {
    return null;
  }
}
