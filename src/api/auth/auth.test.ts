import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from './password.js';
import { hasRole } from './rbac.js';
import { signToken, verifyToken, type AuthPrincipal } from './token.js';

const SECRET = 'test-secret';
const principal: AuthPrincipal = {
  userId: 'u1',
  tenantId: 't1',
  role: 'admin',
  email: 'a@b.test',
};

test('password hash verifies the right password and rejects the wrong one', async () => {
  const hash = await hashPassword('correct horse');
  assert.notEqual(hash, 'correct horse'); // actually hashed
  assert.equal(await verifyPassword('correct horse', hash), true);
  assert.equal(await verifyPassword('wrong', hash), false);
});

test('token round-trips a principal', () => {
  const decoded = verifyToken(signToken(principal, SECRET), SECRET);
  assert.deepEqual(decoded, principal);
});

test('token verify rejects a bad secret and garbage', () => {
  assert.equal(verifyToken(signToken(principal, SECRET), 'other-secret'), null);
  assert.equal(verifyToken('not.a.jwt', SECRET), null);
});

test('rbac is a privilege ordering: higher roles satisfy lower gates', () => {
  assert.equal(hasRole('owner', 'viewer'), true);
  assert.equal(hasRole('admin', 'admin'), true);
  assert.equal(hasRole('viewer', 'viewer'), true);
  assert.equal(hasRole('viewer', 'admin'), false);
  assert.equal(hasRole('admin', 'owner'), false);
});
