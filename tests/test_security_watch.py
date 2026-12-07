import unittest

from scripts.security_watch import is_protected_path, scan_text


class SecurityWatchTests(unittest.TestCase):
    def test_protected_paths(self):
        self.assertTrue(is_protected_path(".github/workflows/deploy.yml"))
        self.assertTrue(is_protected_path("docs/SECURITY.md"))
        self.assertTrue(is_protected_path("settings/.env"))
        self.assertFalse(is_protected_path("README.md"))

    def test_detects_high_confidence_token_without_returning_value(self):
        fake_token = "ghp_" + ("A" * 36)
        findings = scan_text("export TOKEN=" + fake_token)
        self.assertEqual(len(findings), 1)
        self.assertEqual(findings[0]["type"], "credential_pattern")
        self.assertEqual(findings[0]["pattern"], "github_classic_token")
        self.assertNotIn(fake_token, str(findings))

    def test_ignores_placeholder_text(self):
        findings = scan_text("TOKEN=YOUR_GITHUB_TOKEN_HERE")
        self.assertEqual(findings, [])


if __name__ == "__main__":
    unittest.main()
