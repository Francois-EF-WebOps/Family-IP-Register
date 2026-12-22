import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateAssetInput,
  validatePublicationInput,
  registerAsset,
  registerPublication,
  registerDerivative,
  registerRightsEvidence,
  deleteOwnerRecords,
  traceAsset,
  tracePublication,
} from '../src/registry.js';

function fakeDb(firstResult = { asset_id: 'AST-0001' }) {
  const batches = [];
  const statements = [];
  return {
    batches,
    statements,
    prepare(sql) {
      const statement = {
        sql,
        args: [],
        bind(...args) { this.args = args; statements.push(this); return this; },
        async first() { return firstResult; },
        async all() { return { results: [] }; },
        async run() { return { success: true }; },
      };
      return statement;
    },
    async batch(items) {
      batches.push(items);
      return items.map(() => ({ success: true }));
    },
  };
}

test('validates and normalizes asset records', () => {
  const asset = validateAssetInput({
    assetId: 'AST-0001',
    name: '  Original Song  ',
    assetType: 'audio',
    sha256: 'A'.repeat(64),
  });
  assert.equal(asset.name, 'Original Song');
  assert.equal(asset.sha256, 'a'.repeat(64));
  assert.equal(asset.rightsStatus, 'unknown');
});

test('rejects malformed asset identifiers, hashes and rights states', () => {
  assert.throws(() => validateAssetInput({ assetId: 'x', name: 'Song', assetType: 'audio' }));
  assert.throws(() => validateAssetInput({ assetId: 'AST-0001', name: 'Song', assetType: 'audio', sha256: 'bad' }));
  assert.throws(() => validateAssetInput({ assetId: 'AST-0001', name: 'Song', assetType: 'audio', rightsStatus: 'approved-by-ai' }));
});

test('requires explicit owner confirmation for publication registration', () => {
  assert.throws(() => validatePublicationInput({
    url: 'https://youtube.com/watch?v=abcdefghijk',
    ownerConfirmed: false,
  }), /Owner confirmation/);
});

test('normalizes owner-confirmed publication URLs', () => {
  const publication = validatePublicationInput({
    url: 'https://youtu.be/abcdefghijk',
    ownerConfirmed: true,
    assetId: 'AST-0001',
    title: 'Original upload',
  });
  assert.equal(publication.externalId, 'abcdefghijk');
  assert.equal(publication.externalUrl, 'https://www.youtube.com/watch?v=abcdefghijk');
  assert.equal(publication.assetId, 'AST-0001');
});

test('registry requires an authenticated owner and does not take owner from asset input', async () => {
  const db = fakeDb();
  await assert.rejects(() => registerAsset(db, '', {
    assetId: 'AST-0001', name: 'Song', assetType: 'audio',
  }), /Authenticated owner identity/);

  await registerAsset(db, 'owner-from-auth-context', {
    ownerId: 'attacker-controlled-owner',
    assetId: 'AST-0001',
    name: 'Song',
    assetType: 'audio',
  });
  assert.equal(db.batches.length, 1);
  assert.equal(db.batches[0][0].args[0], 'owner-from-auth-context');
});

test('publication, derivative and rights evidence writes are batched atomically', async () => {
  const db = fakeDb();
  await registerPublication(db, 'owner-a', {
    url: 'https://youtube.com/watch?v=abcdefghijk',
    ownerConfirmed: true,
    assetId: 'AST-0001',
  });
  assert.equal(db.batches[0].length, 3);

  await registerDerivative(db, 'owner-a', 'AST-0001', {
    assetId: 'AST-0002',
    name: 'Short clip',
    assetType: 'video',
  });
  assert.equal(db.batches[1].length, 3);

  await registerRightsEvidence(db, 'owner-a', {
    assetId: 'AST-0001',
    evidenceRef: 'dropbox:/evidence/licence.pdf',
    status: 'supporting',
  });
  assert.equal(db.batches[2].length, 2);
});

test('deletes only the authenticated owner records after explicit confirmation', async () => {
  const db = fakeDb();
  await assert.rejects(() => deleteOwnerRecords(db, 'owner-a', false), /Explicit delete confirmation/);
  assert.equal(db.batches.length, 0);
  const result = await deleteOwnerRecords(db, 'owner-a', true);
  assert.deepEqual(result, { deleted: true });
  assert.equal(db.batches.length, 1);
  assert.equal(db.batches[0].length, 6);
  assert.ok(db.batches[0].every((statement) => statement.args[0] === 'owner-a'));
});

test('traces a publication through linked assets and rights evidence using owner-scoped queries', async () => {
  const db = fakeDb();
  const result = await tracePublication(db, 'owner-a', 'https://youtu.be/abcdefghijk');
  assert.equal(result.found, true);
  assert.equal(result.publication.asset_id, 'AST-0001');
  assert.equal(result.assets.length, 0);
  assert.ok(db.statements.every((statement) => statement.args[0] === 'owner-a'));
});

test('returns not found for an unregistered publication or asset', async () => {
  const db = fakeDb(null);
  assert.equal((await tracePublication(db, 'owner-a', 'https://youtu.be/abcdefghijk')).found, false);
  assert.equal((await traceAsset(db, 'owner-a', 'AST-0001')).found, false);
});

test('traces an asset with owner-scoped publication and derivative relationships', async () => {
  const db = fakeDb();
  const result = await traceAsset(db, 'owner-a', 'AST-0001');
  assert.equal(result.found, true);
  assert.equal(result.asset.asset_id, 'AST-0001');
  assert.deepEqual(result.publications, []);
  assert.ok(db.statements.every((statement) => statement.args[0] === 'owner-a'));
});
