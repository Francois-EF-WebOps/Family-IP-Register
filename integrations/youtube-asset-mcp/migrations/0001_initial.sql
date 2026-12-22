PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS assets (
  owner_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  name TEXT NOT NULL,
  asset_type TEXT NOT NULL,
  source_ref TEXT,
  source_version TEXT,
  sha256 TEXT,
  rights_status TEXT NOT NULL DEFAULT 'unknown'
    CHECK (rights_status IN ('unknown', 'pending', 'cleared', 'restricted', 'disputed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, asset_id),
  CHECK (sha256 IS NULL OR (length(sha256) = 64 AND sha256 NOT GLOB '*[^0-9a-fA-F]*'))
);

CREATE TABLE IF NOT EXISTS publications (
  owner_id TEXT NOT NULL,
  publication_id TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform = 'youtube'),
  external_id TEXT NOT NULL,
  external_url TEXT NOT NULL,
  owner_entered_title TEXT,
  owner_confirmed_published_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, publication_id),
  UNIQUE (owner_id, platform, external_id)
);

CREATE TABLE IF NOT EXISTS asset_publications (
  owner_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  publication_id TEXT NOT NULL,
  relationship_type TEXT NOT NULL DEFAULT 'published_as'
    CHECK (relationship_type IN ('published_as', 'featured_in', 'source_material_for')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, asset_id, publication_id, relationship_type),
  FOREIGN KEY (owner_id, asset_id) REFERENCES assets(owner_id, asset_id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, publication_id) REFERENCES publications(owner_id, publication_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS asset_relationships (
  owner_id TEXT NOT NULL,
  source_asset_id TEXT NOT NULL,
  derivative_asset_id TEXT NOT NULL,
  relationship_type TEXT NOT NULL DEFAULT 'derivative_of'
    CHECK (relationship_type IN ('derivative_of', 'adaptation_of', 'translation_of', 'remix_of', 'excerpt_of')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, source_asset_id, derivative_asset_id, relationship_type),
  CHECK (source_asset_id <> derivative_asset_id),
  FOREIGN KEY (owner_id, source_asset_id) REFERENCES assets(owner_id, asset_id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, derivative_asset_id) REFERENCES assets(owner_id, asset_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS rights_evidence (
  owner_id TEXT NOT NULL,
  evidence_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  evidence_ref TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('supporting', 'pending_review', 'disputed', 'rejected')),
  notes TEXT,
  reviewed_by TEXT,
  reviewed_at TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, evidence_id),
  FOREIGN KEY (owner_id, asset_id) REFERENCES assets(owner_id, asset_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audit_events (
  owner_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  target_id TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('success', 'rejected', 'failed')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, event_id)
);

CREATE INDEX IF NOT EXISTS idx_assets_owner_name ON assets(owner_id, name);
CREATE INDEX IF NOT EXISTS idx_publications_owner_created ON publications(owner_id, created_at);
CREATE INDEX IF NOT EXISTS idx_asset_publications_publication ON asset_publications(owner_id, publication_id);
CREATE INDEX IF NOT EXISTS idx_asset_relationships_derivative ON asset_relationships(owner_id, derivative_asset_id);
CREATE INDEX IF NOT EXISTS idx_rights_evidence_asset ON rights_evidence(owner_id, asset_id);
