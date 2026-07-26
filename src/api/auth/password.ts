import bcrypt from 'bcryptjs';

/**
 * Password hashing for the `users.password_hash` column. bcryptjs is pure-JS (no native
 * build step), which keeps `npm install` painless in CI and the web sandbox.
 */
const SALT_ROUNDS = 10;

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, SALT_ROUNDS);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}
