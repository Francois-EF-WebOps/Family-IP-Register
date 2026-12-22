import sqlite3
import unittest
from pathlib import Path


class ProvenanceSchemaTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.execute("PRAGMA foreign_keys = ON")
        schema = Path(__file__).parents[1] / "migrations" / "0001_initial.sql"
        self.db.executescript(schema.read_text(encoding="utf-8"))

    def tearDown(self):
        self.db.close()

    def test_owner_scoped_assets_and_publications(self):
        self.db.execute(
            "INSERT INTO assets (owner_id, asset_id, name, asset_type, rights_status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            ("owner-a", "AST-0001", "Original song", "audio", "unknown", "2026-12-22", "2026-12-22"),
        )
        self.db.execute(
            "INSERT INTO publications (owner_id, publication_id, platform, external_id, external_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            ("owner-a", "PUB-0001", "youtube", "abcdefghijk", "https://www.youtube.com/watch?v=abcdefghijk", "2026-12-22", "2026-12-22"),
        )
        self.db.execute(
            "INSERT INTO asset_publications (owner_id, asset_id, publication_id, created_at) VALUES (?, ?, ?, ?)",
            ("owner-a", "AST-0001", "PUB-0001", "2026-12-22"),
        )
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM asset_publications").fetchone()[0], 1)

    def test_cross_owner_link_is_rejected(self):
        self.db.execute(
            "INSERT INTO assets (owner_id, asset_id, name, asset_type, rights_status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            ("owner-a", "AST-0001", "Original song", "audio", "unknown", "2026-12-22", "2026-12-22"),
        )
        self.db.execute(
            "INSERT INTO publications (owner_id, publication_id, platform, external_id, external_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            ("owner-b", "PUB-0001", "youtube", "abcdefghijk", "https://www.youtube.com/watch?v=abcdefghijk", "2026-12-22", "2026-12-22"),
        )
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(
                "INSERT INTO asset_publications (owner_id, asset_id, publication_id, created_at) VALUES (?, ?, ?, ?)",
                ("owner-a", "AST-0001", "PUB-0001", "2026-12-22"),
            )

    def test_rights_status_is_constrained(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(
                "INSERT INTO assets (owner_id, asset_id, name, asset_type, rights_status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                ("owner-a", "AST-0001", "Original song", "audio", "approved-by-ai", "2026-12-22", "2026-12-22"),
            )

    def test_sha256_format_is_constrained(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(
                "INSERT INTO assets (owner_id, asset_id, name, asset_type, sha256, rights_status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                ("owner-a", "AST-0001", "Original song", "audio", "not-a-hash", "unknown", "2026-12-22", "2026-12-22"),
            )


if __name__ == "__main__":
    unittest.main()
