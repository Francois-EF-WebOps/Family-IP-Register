# YouTube Asset Provenance — Core v0.1

This package is the first implementation slice for Family-IP-Register issue #35.

## Current capability

- Validates public YouTube channel references (channel ID or channel handle URL).
- Resolves a channel's uploads playlist through YouTube Data API v3.
- Previews one page of public uploads without downloading audiovisual content.
- Validates YouTube video URLs before an owner registers them.
- Provides D1 schema and owner-scoped registry operations for assets, publications, derivatives, rights evidence and audit events.

## Deliberate boundaries

- This package does not yet expose a public Worker or MCP endpoint.
- No API response is persisted. YouTube API metadata is returned as a live preview only.
- Durable publication records must be supplied or confirmed by the owner. The database stores the owner's publication reference and provenance annotations, not a permanent copy of API metadata.
- Original media stays in existing owner-controlled storage. This service stores references and optional SHA-256 values only.
- No video/audio download, media processing, upload, publication, or rights-clearance automation.
- No deployment is claimed.

## YouTube API

Set YOUTUBE_API_KEY only as a Cloudflare Worker secret when the adapter is hosted. Never commit it to this repository.

The discovery flow uses:
1. channels.list to resolve the channel's uploads playlist.
2. playlistItems.list to preview uploaded videos.

Use the uploads playlist, not search.list, to avoid unnecessary quota consumption. The preview is paginated and returns a retrieval timestamp.

## Local checks

    npm test
    npm run check
    python3 -m unittest discover -s tests -v

## Data ownership and authorization

The future Worker must derive owner_id from its verified MCP OAuth context. Never accept owner_id from tool arguments. Every D1 query and write must scope by that authenticated owner ID. Do not deploy an unauthenticated endpoint over private records.

See issue #35 for the complete acceptance criteria and deployment prerequisites.
