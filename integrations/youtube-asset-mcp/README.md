# YouTube Asset Provenance — v0.1

This package is the private, cloud-hosted creative asset provenance service tracked by Family-IP-Register issue #35.

## Current implementation

- Validates public YouTube channel references (channel ID or channel handle URL).
- Resolves a channel's uploads playlist through YouTube Data API v3.
- Previews one page of public uploads with pagination support.
- Validates YouTube video URLs before owner registration.
- Provides D1 schema for owner-scoped assets, publications, source/derivative relationships, rights evidence and audit events.
- Provides owner-scoped registry operations for registration, search, reconciliation, rights evidence, JSONL export and explicit deletion.
- Exposes read and write tools through a remote MCP server using Streamable HTTP and OAuth.
- Uses a single-owner passphrase authorization flow. Write access is separately granted for each MCP client.

## Data and security boundaries

- The public GitHub repository contains code, schemas and tests only.
- Private owner records live in Cloudflare D1.
- The authenticated owner ID is derived from OAuth token properties. MCP tool arguments cannot select another owner.
- Read-only MCP clients receive discovery, search, reconciliation and export tools. Write tools are exposed only when the owner grants write access during authorization.
- Owner passphrase must be at least 32 characters and is stored only as a Cloudflare Worker secret.
- No API response is persisted. YouTube API metadata is returned as a live preview only.
- Durable publication records are owner-entered/confirmed references and provenance annotations.
- Original media remains in owner-controlled storage. This service stores references and optional SHA-256 values only.
- No YouTube video/audio download, media processing, upload, publication or automated rights clearance.
- The delete-all tool requires write access and explicit confirmation.

## YouTube API

Set YOUTUBE_API_KEY only as a Cloudflare Worker secret. Restrict the key to YouTube Data API v3. Never commit it to this repository.

Discovery uses:
1. channels.list to resolve the channel's uploads playlist.
2. playlistItems.list to preview uploaded videos.

Use the uploads playlist, not search.list, to avoid unnecessary quota consumption. API metadata is not cached or written to D1/GitHub in v0.1.

## Cloudflare setup required before deployment

1. Create a Cloudflare account and a D1 database named family-ip-youtube-asset-provenance.
2. Create a KV namespace for OAuth state.
3. Replace the placeholder D1 and KV IDs in wrangler.jsonc.
4. Replace MCP_RESOURCE with the exact deployed /mcp URL.
5. Configure Worker secrets OWNER_PASSPHRASE (minimum 32 characters) and YOUTUBE_API_KEY.
6. Apply D1 migrations, then deploy the Worker.
7. Verify /health, /privacy, /terms and authenticated MCP access before connecting any production records.

The current wrangler.jsonc contains placeholder resource IDs. Do not deploy until they are replaced.

## Local checks

    npm install
    npm test
    npm run check
    python3 -m unittest discover -s tests -v
    npx wrangler deploy --dry-run --outdir=dist

## MCP tools

Read-only:
- youtube_channel_discover
- youtube_publications_preview
- asset_search
- publication_reconcile
- provenance_export

Write-enabled only after owner grants write access:
- asset_register
- publication_register
- derivative_register
- rights_evidence_register
- provenance_delete_all

## Policy links

- [YouTube Terms of Service](https://www.youtube.com/t/terms)
- [YouTube API Services Developer Policies](https://developers.google.com/youtube/terms/developer-policies)
- [Google Privacy Policy](https://policies.google.com/privacy)

No deployment is claimed until the Cloudflare resources, secrets and live owner-authorized test are configured and verified.
