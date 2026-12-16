# Production Control Centre — GitHub Pages deployment

The Production Control Centre is published from `production-control/` by
`.github/workflows/deploy-production-control.yml`. The workflow is restricted
to pushes to `main` that touch the app or its deployment workflow, plus
manual `workflow_dispatch`.

## One-time repository prerequisite

A repository owner must enable Pages once; the workflow does not attempt to
change repository settings because the workflow's `GITHUB_TOKEN` is not a
reliable mechanism for enabling a repository feature.

1. Open the repository's **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **GitHub Actions**.
3. Save the setting.

The workflow checks the Pages API before configuration and emits an actionable
error if Pages is unavailable or its source is not GitHub Actions. Keep the
workflow permissions limited to `contents: read`, `pages: write`, and
`id-token: write`.

## Deployment scope and verification

The artifact is built from `production-control/` only. The repository root
must never be uploaded as the Pages artifact. Before upload, the workflow checks
that `index.html`, `app.css`, `app.js`, and `README.md` exist and are
non-empty, and parses the workflow YAML.

A successful Actions run is not by itself proof that the public site works.
After deployment, open the Pages URL from the workflow's deployment
environment and smoke-test the app in a browser. Do not report the site as live
until that check succeeds.
