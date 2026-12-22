import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyOwnerPassphrase } from '../src/auth.js';

test('accepts only the configured high-entropy owner passphrase', async () => {
  const secret = '0123456789abcdef0123456789abcdef';
  assert.equal(await verifyOwnerPassphrase(secret, secret), true);
  assert.equal(await verifyOwnerPassphrase('different-secret-value-1234567890', secret), false);
});

test('rejects missing and short owner passphrases', async () => {
  assert.equal(await verifyOwnerPassphrase('', '0123456789abcdef0123456789abcdef'), false);
  assert.equal(await verifyOwnerPassphrase('short', '0123456789abcdef0123456789abcdef'), false);
  assert.equal(await verifyOwnerPassphrase('0123456789abcdef0123456789abcdef', 'short'), false);
});
