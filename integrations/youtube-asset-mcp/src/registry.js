import { parseVideoReference } from './youtube.js';

const RIGHTS_STATES = new Set(['unknown', 'pending', 'cleared', 'restricted', 'disputed']);
const ASSET_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{2,127}$/;

export function validateAssetInput(input) {
  if (!input || typeof input !== 'object') throw new Error('Asset input is required.');
  if (typeof input.assetId !== 'string' || !ASSET_ID_PATTERN.test(input.assetId)) {
    throw new Error('assetId must be 3-128 safe identifier characters.');
  }
  if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 240) {
    throw new Error('Asset name must contain 1-240 characters.');
  }
  if (typeof input.assetType !== 'string' || !/^[a-z][a-z0-9_-]{1,31}$/.test(input.assetType)) {
    throw new Error('assetType must be a lowercase type token.');
  }
  if (input.sha256 != null && !/^[a-fA-F0-9]{64}$/.test(input.sha256)) {
    throw new Error('sha256 must be a 64-character hexadecimal digest.');
  }
  const rightsStatus = input.rightsStatus ?? 'unknown';
  if (!RIGHTS_STATES.has(rightsStatus)) throw new Error('Unsupported rightsStatus.');
  return {
    assetId: input.assetId,
    name: input.name.trim(),
    assetType: input.assetType,
    sourceRef: typeof input.sourceRef === 'string' ? input.sourceRef.trim() : null,
    sourceVersion: typeof input.sourceVersion === 'string' ? input.sourceVersion.trim() : null,
    sha256: input.sha256?.toLowerCase() ?? null,
    rightsStatus,
  };
}

export function validatePublicationInput(input) {
  if (!input || typeof input !== 'object') throw new Error('Publication input is required.');
  if (input.ownerConfirmed !== true) {
    throw new Error('Owner confirmation is required before registering a publication.');
  }
  const parsed = parseVideoReference(input.url);
  if (input.assetId != null && (typeof input.assetId !== 'string' || !ASSET_ID_PATTERN.test(input.assetId))) {
    throw new Error('assetId is invalid.');
  }
  const title = input.title == null ? null : String(input.title).trim();
  if (title && title.length > 240) throw new Error('Publication title is too long.');
  return {
    publicationId: input.publicationId || crypto.randomUUID(),
    platform: 'youtube',
    externalId: parsed.videoId,
    externalUrl: parsed.canonicalUrl,
    ownerEnteredTitle: title || null,
    ownerConfirmedPublishedAt: input.publishedAt || null,
    assetId: input.assetId || null,
  };
}

export async function registerAsset(db, ownerId, input, now = new Date().toISOString()) {
  if (!ownerId) throw new Error('Authenticated owner identity is required.');
  const asset = validateAssetInput(input);
  await db.prepare(
    'INSERT INTO assets (owner_id, asset_id, name, asset_type, source_ref, source_version, sha256, rights_status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(ownerId, asset.assetId, asset.name, asset.assetType, asset.sourceRef, asset.sourceVersion, asset.sha256, asset.rightsStatus, now, now).run();
  await writeAudit(db, ownerId, 'asset.register', asset.assetId, 'success', now);
  return asset;
}

export async function registerPublication(db, ownerId, input, now = new Date().toISOString()) {
  if (!ownerId) throw new Error('Authenticated owner identity is required.');
  const publication = validatePublicationInput(input);

  if (publication.assetId) {
    const asset = await db.prepare(
      'SELECT asset_id FROM assets WHERE owner_id = ? AND asset_id = ?'
    ).bind(ownerId, publication.assetId).first();
    if (!asset) throw new Error('The linked asset does not exist for this owner.');
  }

  await db.prepare(
    'INSERT INTO publications (owner_id, publication_id, platform, external_id, external_url, owner_entered_title, owner_confirmed_published_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(ownerId, publication.publicationId, publication.platform, publication.externalId, publication.externalUrl, publication.ownerEnteredTitle, publication.ownerConfirmedPublishedAt, now, now).run();

  if (publication.assetId) {
    await db.prepare(
      "INSERT INTO asset_publications (owner_id, asset_id, publication_id, relationship_type, created_at) VALUES (?, ?, ?, 'published_as', ?)"
    ).bind(ownerId, publication.assetId, publication.publicationId, now).run();
  }

  await writeAudit(db, ownerId, 'publication.register', publication.publicationId, 'success', now);
  return publication;
}

export async function registerDerivative(db, ownerId, sourceAssetId, derivativeInput, now = new Date().toISOString()) {
  if (!ownerId) throw new Error('Authenticated owner identity is required.');
  const source = await db.prepare(
    'SELECT asset_id FROM assets WHERE owner_id = ? AND asset_id = ?'
  ).bind(ownerId, sourceAssetId).first();
  if (!source) throw new Error('The source asset does not exist for this owner.');

  const derivative = await registerAsset(db, ownerId, derivativeInput, now);
  await db.prepare(
    "INSERT INTO asset_relationships (owner_id, source_asset_id, derivative_asset_id, relationship_type, created_at) VALUES (?, ?, ?, 'derivative_of', ?)"
  ).bind(ownerId, sourceAssetId, derivative.assetId, now).run();
  await writeAudit(db, ownerId, 'asset.derivative.register', derivative.assetId, 'success', now);
  return { sourceAssetId, derivative };
}

export async function searchAssets(db, ownerId, query = '') {
  if (!ownerId) throw new Error('Authenticated owner identity is required.');
  const term = '%' + String(query).trim().slice(0, 120) + '%';
  const result = await db.prepare(
    'SELECT asset_id AS assetId, name, asset_type AS assetType, source_ref AS sourceRef, source_version AS sourceVersion, sha256, rights_status AS rightsStatus, created_at AS createdAt FROM assets WHERE owner_id = ? AND (asset_id LIKE ? OR name LIKE ?) ORDER BY created_at DESC LIMIT 100'
  ).bind(ownerId, term, term).all();
  return result.results || [];
}

export async function reconcileOwner(db, ownerId) {
  if (!ownerId) throw new Error('Authenticated owner identity is required.');
  const [unlinkedPublications, unpublishedAssets, unresolvedRights] = await Promise.all([
    db.prepare(
      'SELECT p.publication_id AS publicationId, p.external_url AS url, p.owner_entered_title AS title FROM publications p LEFT JOIN asset_publications ap ON ap.owner_id = p.owner_id AND ap.publication_id = p.publication_id WHERE p.owner_id = ? AND ap.publication_id IS NULL'
    ).bind(ownerId).all(),
    db.prepare(
      'SELECT a.asset_id AS assetId, a.name, a.rights_status AS rightsStatus FROM assets a LEFT JOIN asset_publications ap ON ap.owner_id = a.owner_id AND ap.asset_id = a.asset_id WHERE a.owner_id = ? AND ap.asset_id IS NULL'
    ).bind(ownerId).all(),
    db.prepare(
      "SELECT asset_id AS assetId, name, rights_status AS rightsStatus FROM assets WHERE owner_id = ? AND rights_status IN ('unknown', 'pending', 'disputed')"
    ).bind(ownerId).all(),
  ]);
  return {
    unlinkedPublications: unlinkedPublications.results || [],
    unpublishedAssets: unpublishedAssets.results || [],
    unresolvedRights: unresolvedRights.results || [],
  };
}

export async function exportOwnerRecords(db, ownerId) {
  if (!ownerId) throw new Error('Authenticated owner identity is required.');
  const tables = ['assets', 'publications', 'asset_publications', 'asset_relationships', 'rights_evidence'];
  const lines = [];
  for (const table of tables) {
    const rows = await db.prepare('SELECT * FROM ' + table + ' WHERE owner_id = ?').bind(ownerId).all();
    for (const row of rows.results || []) {
      lines.push(JSON.stringify({ schemaVersion: '0.1.0', recordType: table, record: row }));
    }
  }
  return lines.join('\n') + (lines.length ? '\n' : '');
}

async function writeAudit(db, ownerId, operation, targetId, outcome, now) {
  await db.prepare(
    'INSERT INTO audit_events (owner_id, event_id, actor_id, operation, target_id, outcome, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).bind(ownerId, crypto.randomUUID(), ownerId, operation, targetId, outcome, now).run();
}
