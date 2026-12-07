# Security and Privacy

**Status:** Minimum repository security policy; not a certification or complete security audit.

## Scope and trust boundaries

This repository is public and contains static previews, local-first browser code, deterministic generation scripts, documentation, and GitHub Actions workflows. It is not an authenticated multi-user service.

- Treat pull-request content, generated job JSON, browser storage, downloaded files, and external metadata as untrusted input.
- Browser `localStorage` is user-editable and is shared by pages on the same origin. It is not a secret store or a trusted source of structured data.
- Character Studio saves are convenience state only. Never store passwords, access tokens, private family records, or confidential source material in browser storage or exported files.
- SVG and HTML rendering must validate values used in markup contexts; escaping display text alone does not validate SVG attributes or CSS values.
- Generated files are drafts. Human review is required before publication, sale, or operational use.

## GitHub Actions

- Workflows must declare the minimum required `GITHUB_TOKEN` permissions.
- Pull-request workflows must not receive write-capable secrets or deployment credentials.
- Deployment runs only from the trusted default branch and uses a protected deployment environment where available.
- `GH_PORTFOLIO_TOKEN`, if configured, should be a fine-grained, read-only token scoped only to the repositories needed for inventory. Prefer short expiry and rotate it if exposure is suspected.
- Pin third-party actions to reviewed full commit SHAs before treating a workflow as hardened. Version tags alone are mutable references.
- Do not print tokens or include them in artifacts, logs, generated reports, or issue comments.

## Reporting

Do not publish exploit details, secret values, personal data, or private records in public issues. Use GitHub's private vulnerability reporting feature if it is enabled for this repository; otherwise contact the repository maintainer privately through GitHub.

## Current limitations

- GitHub Pages is a public static hosting surface; it provides no application authentication or private-data boundary.
- Browser-local saves are not encrypted and may be read or changed by scripts running on the same origin.
- This document records repository-level expectations. It does not establish that account settings, branch protection, secret scanning, dependency review, or all portfolio repositories have been verified.


## Repository security watch

The `.github/workflows/security-watch.yml` workflow and `scripts/security_watch.py` provide repository-level integrity and high-confidence credential-pattern monitoring.

- Runs on pushes to `main`, pull requests, manual dispatch, and a daily schedule.
- Checks changed files for known high-confidence credential formats.
- Checks changes to security-sensitive paths, including workflow definitions, security policy, CODEOWNERS, the monitor itself, and environment/credential filenames.
- The daily/manual full scan checks tracked text files.
- Trusted push/scheduled runs create a GitHub issue containing finding types, paths, line numbers, and pattern names only. Secret values and source snippets are never included.
- Pull-request runs report in the Actions summary only; they do not create issues or receive a separately supplied secret.
- The workflow uses the built-in GitHub token with read-only contents access and issue creation permission. Checkout credentials are not persisted in Git configuration.

### What this monitor does not detect

This is a repository integrity and credential-pattern monitor, not an account intrusion detector or a read-access honeypot. GitHub Actions does not provide ordinary file-read or clone events to this workflow. It cannot detect silent viewing, cloning, account sign-ins, access to unrelated repositories, or activity in bank/email/cloud accounts. It is not a substitute for GitHub Secret Scanning, audit logs on eligible plans, branch rules, or account-level MFA/passkey protections.

A true read-access canary requires a separately configured private callback endpoint and access logging. No such endpoint is currently configured; therefore no read-access honeypot is claimed as deployed.

### Response procedure

1. Open the alert issue and verify the commit, actor, changed paths, and workflow run in GitHub.
2. For a confirmed credential pattern, revoke/rotate the credential first; then inspect commit history and connected services.
3. Do not paste secret values into public issues or logs.
4. If the change is authorised, document the expected change and close the alert with evidence.
5. Treat pattern matches as leads, not proof of compromise.
