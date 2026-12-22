import { parseVideoReference } from './youtube.js';

const RIGHTS_STATES = new Set(['unknown', 'pending', 'cleared', 'restricted', 'disputed']);
const EVIDENCE_STATES = new Set(['supporting', 'pending_review', 'disputed', 'rejected']);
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
  if (input.sourceRef != null && (typeof input.sourceRef !== 'string' || input.sourceRef.length > 1024)) {
    throw new Error('sourceRef must be a string of at most 1024 characters.');
  }
  if (input.sourceVersion != null && (typeof input.sourceVersion !== 'string' || input.sourceVersion.length > 240)) {
    throw new Error('sourceVersion must be a string of at most 240 characters.');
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
  const publicationId = input.publicationId || crypto.randomUUID();
  if (typeof publicationId !== 'string' || !ASSET_ID_PATTERN.test(publicationId)) {
    throw new Error('publicationId is invalid.');
  }
  const title = input.title == null ? null : String(input.title).trim();
  if (title && title.length > 240) throw new Error('Publication title is too long.');
  let publishedAt = input.publishedAt || null;
  if (publishedAt != null) {
    if (typeof publishedAt !== 'string' || Number.isNaN(Date.parse(publishedAt))) {
      throw new Error('publishedAt must be a valid date string.');
    }
  }
  return {
    publicationId,
    platform: 'youtube',
    externalId: parsed.videoId,
    externalUrl: parsed.canonicalUrl,
    ownerEnteredTitle: title || null,
    ownerConfirmedPublishedAt: publishedAt,
    assetId: input.assetId || null,
  };
}

export async function registerAsset(db, ownerId, input, now = new Date().toISOString()) {
  if (!ownerId) throw new Error('Authenticated owner identity is required.');
  const asset = validateAssetInput(input);
  await db.batch([
    db.prepare(
      'INSERT INTO assets (owner_id, asset_id, name, asset_type, source_ref, source_version, sha256, rights_status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(ownerId, asset.assetId, asset.name, asset.assetType, asset.sourceRef, asset.sourceVersion, asset.sha256, asset.rightsStatus, now, now),
    auditStatement(db, ownerId, 'asset.register', asset.assetId, 'success', now),
  ]);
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

  const statements = [
    db.prepare(
      'INSERT INTO publications (owner_id, publication_id, platform, external_id, external_url, owner_entered_title, owner_confirmed_published_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(ownerId, publication.publicationId, publication.platform, publication.externalId, publication.externalUrl, publication.ownerEnteredTitle, publication.ownerConfirmedPublishedAt, now, now),
  ];

  if (publication.assetId) {
    statements.push(db.prepare(
      "INSERT INTO asset_publications (owner_id, asset_id, publication_id, relationship_type, created_at) VALUES (?, ?, ?, 'published_as', ?)"
    ).bind(ownerId, publication.assetId, publication.publicationId, now));
  }
  statements.push(auditStatement(db, ownerId, 'publication.register', publication.publicationId, 'success', now));
  await db.batch(statements);
  return publication;
}

export async function registerDerivative(db, ownerId, sourceAssetId, derivativeInput, now = new Date().toISOString()) {
  if (!ownerId) throw new Error('Authenticated owner identity is required.');
  if (typeof sourceAssetId !== 'string' || !ASSET_ID_PATTERN.test(sourceAssetId)) {
    throw new Error('sourceAssetId is invalid.');
  }
  const source = await db.prepare(
    'SELECT asset_id FROM assets WHERE owner_id = ? AND asset_id = ?'
  ).bind(ownerId, sourceAssetId).first();
  if (!source) throw new Error('The source asset does not exist for this owner.');

  const derivative = validateAssetInput(derivativeInput);
  await db.batch([
    db.prepare(
      'INSERT INTO assets (owner_id, asset_id, name, asset_type, source_ref, source_version, sha256, rights_status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(ownerId, derivative.assetId, derivative.name, derivative.assetType, derivative.sourceRef, derivative.sourceVersion, derivative.sha256, derivative.rightsStatus, now, now),
    db.prepare(
      "INSERT INTO asset_relationships (owner_id, source_asset_id, derivative_asset_id, relationship_type, created_at) VALUES (?, ?, ?, 'derivative_of', ?)"
    ).bind(ownerId, sourceAssetId, derivative.assetId, now),
    auditStatement(db, ownerId, 'asset.derivative.register', derivative.assetId, 'success', now),
  ]);
  return { sourceAssetId, derivative };
}

export async function registerRightsEvidence(db, ownerId, input, now = new Date().toISOString()) {
  if (!ownerId) throw new Error('Authenticated owner identity is required.');
  if (!input || typeof input !== 'object') throw new Error('Rights evidence input is required.');
  if (typeof input.assetId !== 'string' || !ASSET_ID_PATTERN.test(input.assetId)) throw new Error('assetId is invalid.');
  if (typeof input.evidenceRef !== 'string' || !input.evidenceRef.trim() || input.evidenceRef.length > 1024) {
    throw new Error('evidenceRef must contain 1-1024 characters.');
  }
  if (!EVIDENCE_STATES.has(input.status)) throw new Error('Unsupported evidence status.');
  const asset = await db.prepare(
    'SELECT asset_id FROM assets WHERE owner_id = ? AND asset_id = ?'
  ).bind(ownerId, input.assetId).first();
  if (!asset) throw new Error('The evidence target asset does not exist for this owner.');

  const evidenceId = input.evidenceId || crypto.randomUUID();
  if (typeof evidenceId !== 'string' || !ASSET_ID_PATTERN.test(evidenceId)) throw new Error('evidenceId is invalid.');
  const notes = input.notes == null ? null : String(input.notes).slice(0, 2000);
  await db.batch([
    db.prepare(
      'INSERT INTO rights_evidence (owner_id, evidence_id, asset_id, evidence_ref, status, notes, reviewed_by, reviewed_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(ownerId, evidenceId, input.assetId, input.evidenceRef.trim(), input.status, notes, input.status === 'pending_review' ? null : ownerId, input.status === 'pending_review' ? null : now, now),
    auditStatement(db, ownerId, 'rights.evidence.register', evidenceId, 'success', now),
  ]);
  return { evidenceId, assetId: input.assetId, evidenceRef: input.evidenceRef.trim(), status: input.status };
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
  const [unlinkedPublications, unlinkedAssets, unresolvedRights] = await Promise.all([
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
    unlinkedAssets: unlinkedAssets.results || [],
    unresolvedRights: unresolvedRights.results || [],
  };
}

export async function exportOwnerRecords(db, ownerId) {
  if (!ownerId) throw new Error('Authenticated owner identity is required.');
  const tables = ['assets', 'publications', 'asset_publications', 'asset_relationships', 'rights_evidence', 'audit_events'];
  const lines = [];
  for (const table of tables) {
    const rows = await db.prepare('SELECT * FROM ' + table + ' WHERE owner_id = ?').bind(ownerId).all();
    for (const row of rows.results || []) {
      lines.push(JSON.stringify({ schemaVersion: '0.1.0', recordType: table, record: row }));
    }
  }
  return lines.join('\n') + (lines.length ? '\n' : '');
}

function auditStatement(db, ownerId, operation, targetId, outcome, now) {
  return db.prepare(
    'INSERT INTO audit_events (owner_id, event_id, actor_id, operation, target_id, outcome, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).bind(ownerId, crypto.randomUUID(), ownerId, operation, targetId, outcome, now);
}

export async function deleteOwnerRecords(db, ownerId, confirmDelete) {
  if (!ownerId) throw new Error('Authenticated owner identity is required.');
  if (confirmDelete !== true) throw new Error('Explicit delete confirmation is required.');
  await db.batch([
    db.prepare('DELETE FROM rights_evidence WHERE owner_id = ?').bind(ownerId),
    db.prepare('DELETE FROM asset_publications WHERE owner_id = ?').bind(ownerId),
    db.prepare('DELETE FROM asset_relationships WHERE owner_id = ?').bind(ownerId),
    db.prepare('DELETE FROM publications WHERE owner_id = ?').bind(ownerId),
    db.prepare('DELETE FROM assets WHERE owner_id = ?').bind(ownerId),
    db.prepare('DELETE FROM audit_events WHERE owner_id = ?').bind(ownerId),
  ]);
  return { deleted: true };
}

export async function tracePublication(db, ownerId, url) {
  if (!ownerId) throw new Error('Authenticated owner identity is required.');
  const parsed = parseVideoReference(url);
  const publication = await db.prepare(
    "SELECT publication_id AS publicationId, platform, external_id AS externalId, external_url AS url, owner_entered_title AS title, owner_confirmed_published_at AS publishedAt, created_at AS createdAt FROM publications WHERE owner_id = ? AND platform = 'youtube' AND external_id = ?"
  ).bind(ownerId, parsed.videoId).first();
  if (!publication) return { found: false, videoId: parsed.videoId, url: parsed.canonicalUrl };

  const [assets, relationships, rightsEvidence] = await Promise.all([
    db.prepare(
      'SELECT a.asset_id AS assetId, a.name, a.asset_type AS assetType, a.source_ref AS sourceRef, a.source_version AS sourceVersion, a.sha256, a.rights_status AS rightsStatus FROM asset_publications ap JOIN assets a ON a.owner_id = ap.owner_id AND a.asset_id = ap.asset_id WHERE ap.owner_id = ? AND ap.publication_id = ?'
    ).bind(ownerId, publication.publicationId).all(),
    db.prepare(
      'SELECT ar.source_asset_id AS sourceAssetId, source.name AS sourceName, ar.derivative_asset_id AS derivativeAssetId, derivative.name AS derivativeName, ar.relationship_type AS relationshipType FROM asset_relationships ar JOIN assets source ON source.owner_id = ar.owner_id AND source.asset_id = ar.source_asset_id JOIN assets derivative ON derivative.owner_id = ar.owner_id AND derivative.asset_id = ar.derivative_asset_id WHERE ar.owner_id = ? AND (ar.source_asset_id IN (SELECT asset_id FROM asset_publications WHERE owner_id = ? AND publication_id = ?) OR ar.derivative_asset_id IN (SELECT asset_id FROM asset_publications WHERE owner_id = ? AND publication_id = ?))'
    ).bind(ownerId, ownerId, publication.publicationId, ownerId, publication.publicationId).all(),
    db.prepare(
      'SELECT re.evidence_id AS evidenceId, re.asset_id AS assetId, re.evidence_ref AS evidenceRef, re.status, re.notes, re.reviewed_by AS reviewedBy, re.reviewed_at AS reviewedAt FROM rights_evidence re JOIN asset_publications ap ON ap.owner_id = re.owner_id AND ap.asset_id = re.asset_id WHERE re.owner_id = ? AND ap.publication_id = ?'
    ).bind(ownerId, publication.publicationId).all(),
  ]);

  return {
    found: true,
    publication,
    assets: assets.results || [],
    derivativeRelationships: relationships.results || [],
    rightsEvidence: rightsEvidence.results || [],
  };
}

export async function traceAsset(db, ownerId, assetId) {
  if (!ownerId) throw new Error('Authenticated owner identity is required.');
  if (typeof assetId !== 'string' || !ASSET_ID_PATTERN.test(assetId)) throw new Error('assetId is invalid.');
  const asset = await db.prepare(
    'SELECT asset_id AS assetId, name, asset_type AS assetType, source_ref AS sourceRef, source_version AS sourceVersion, sha256, rights_status AS rightsStatus, created_at AS createdAt FROM assets WHERE owner_id = ? AND asset_id = ?'
  ).bind(ownerId, assetId).first();
  if (!asset) return { found: false, assetId };

  const [publications, parentRelationships, derivativeRelationships, rightsEvidence] = await Promise.all([
    db.prepare(
      'SELECT p.publication_id AS publicationId, p.platform, p.external_id AS externalId, p.external_url AS url, p.owner_entered_title AS title, ap.relationship_type AS relationshipType FROM asset_publications ap JOIN publications p ON p.owner_id = ap.owner_id AND p.publication_id = ap.publication_id WHERE ap.owner_id = ? AND ap.asset_id = ?'
    ).bind(ownerId, assetId).all(),
    db.prepare(
      'SELECT ar.source_asset_id AS sourceAssetId, source.name AS sourceName, ar.relationship_type AS relationshipType FROM asset_relationships ar JOIN assets source ON source.owner_id = ar.owner_id AND source.asset_id = ar.source_asset_id WHERE ar.owner_id = ? AND ar.derivative_asset_id = ?'
    ).bind(ownerId, assetId).all(),
    db.prepare(
      'SELECT ar.derivative_asset_id AS derivativeAssetId, derivative.name AS derivativeName, ar.relationship_type AS relationshipType FROM asset_relationships ar JOIN assets derivative ON derivative.owner_id = ar.owner_id AND derivative.asset_id = ar.derivative_asset_id WHERE ar.owner_id = ? AND ar.source_asset_id = ?'
    ).bind(ownerId, assetId).all(),
    db.prepare(
      'SELECT evidence_id AS evidenceId, evidence_ref AS evidenceRef, status, notes, reviewed_by AS reviewedBy, reviewed_at AS reviewedAt FROM rights_evidence WHERE owner_id = ? AND asset_id = ?'
    ).bind(ownerId, assetId).all(),
  ]);

  return {
    found: true,
    asset,
    publications: publications.results || [],
    derivedFrom: parentRelationships.results || [],
    derivatives: derivativeRelationships.results || [],
    rightsEvidence: rightsEvidence.results || [],
  };
}
