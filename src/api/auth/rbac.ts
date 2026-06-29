/**
 * Role-based access control. Roles are totally ordered by privilege, so a single
 * "minimum role" check covers every endpoint: a higher role satisfies any lower bar.
 * Mirrors the `users.role` enum in the DB schema.
 */
export type Role = 'owner' | 'admin' | 'viewer';

// Higher number = more privilege. owner ⊇ admin ⊇ viewer.
const RANK: Record<Role, number> = { viewer: 1, admin: 2, owner: 3 };

/** True when `role` meets or exceeds `minimum` — e.g. an owner passes a `viewer` gate. */
export function hasRole(role: Role, minimum: Role): boolean {
  return RANK[role] >= RANK[minimum];
}
