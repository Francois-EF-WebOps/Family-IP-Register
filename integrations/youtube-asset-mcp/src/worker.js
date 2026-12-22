import { env } from 'cloudflare:workers';
import OAuthProvider from '@cloudflare/workers-oauth-provider';
import { McpServer } from '@modelcontextprotocol/server';
import { createMcpHandler, getMcpAuthContext } from 'agents/mcp/server';
import { z } from 'zod';
import {
  deleteOwnerRecords,
  exportOwnerRecords,
  reconcileOwner,
  registerAsset,
  registerDerivative,
  registerPublication,
  registerRightsEvidence,
  searchAssets,
  traceAsset,
  tracePublication,
} from './registry.js';
import { previewPublicUploads, resolveUploadsPlaylist } from './youtube.js';
import { handleAuthRequest } from './auth.js';

function textResult(value) {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] };
}

function textError(error) {
  return { isError: true, content: [{ type: 'text', text: error instanceof Error ? error.message : 'Operation failed.' }] };
}

function getIdentity() {
  const context = getMcpAuthContext();
  const props = context?.props;
  if (!props?.ownerId) throw new Error('Authenticated owner identity is missing.');
  return { ownerId: props.ownerId, canWrite: props.canWrite === true };
}

function requireWrite(identity) {
  if (!identity.canWrite) throw new Error('This MCP client has read-only permission. Reauthorize it with write access to perform this operation.');
}

function createServer() {
  const server = new McpServer({
    name: 'Family-IP-Register YouTube Asset Provenance',
    version: '0.1.0',
  });
  const identity = getIdentity();

  server.registerTool(
    'youtube_channel_discover',
    {
      description: 'Resolve an owner-supplied public YouTube channel ID or channel URL to its uploads playlist. Returns live metadata only; does not persist it.',
      inputSchema: z.object({ channelReference: z.string().min(3).max(512) }),
    },
    async ({ channelReference }) => {
      try {
        if (!env.YOUTUBE_API_KEY) throw new Error('YOUTUBE_API_KEY is not configured.');
        return textResult(await resolveUploadsPlaylist(channelReference, env.YOUTUBE_API_KEY));
      } catch (error) { return textError(error); }
    },
  );

  server.registerTool(
    'youtube_publications_preview',
    {
      description: 'Preview one page of public uploads from an uploads playlist. Returns live YouTube API metadata with a retrieval timestamp; no video/audio is downloaded and no API metadata is persisted.',
      inputSchema: z.object({
        uploadsPlaylistId: z.string().min(3).max(128),
        maxResults: z.number().int().min(1).max(50).optional(),
        pageToken: z.string().max(2048).optional(),
      }),
    },
    async ({ uploadsPlaylistId, maxResults, pageToken }) => {
      try {
        if (!env.YOUTUBE_API_KEY) throw new Error('YOUTUBE_API_KEY is not configured.');
        return textResult(await previewPublicUploads(uploadsPlaylistId, env.YOUTUBE_API_KEY, { maxResults, pageToken }));
      } catch (error) { return textError(error); }
    },
  );

  server.registerTool(
    'asset_search',
    {
      description: 'Search the authenticated owner’s private creative asset register. Read-only.',
      inputSchema: z.object({ query: z.string().max(120).optional() }),
    },
    async ({ query }) => {
      try { return textResult(await searchAssets(env.DB, identity.ownerId, query || '')); }
      catch (error) { return textError(error); }
    },
  );

  server.registerTool(
    'publication_trace',
    {
      description: 'Trace an owner-registered YouTube publication to its linked original assets, source/derivative relationships and recorded rights evidence. Read-only; does not infer permission.',
      inputSchema: z.object({ url: z.string().url().max(1024) }),
    },
    async ({ url }) => {
      try { return textResult(await tracePublication(env.DB, identity.ownerId, url)); }
      catch (error) { return textError(error); }
    },
  );

  server.registerTool(
    'asset_trace',
    {
      description: 'Trace an asset to its registered publications, parent source assets, derivatives and rights evidence. Read-only; does not infer permission.',
      inputSchema: z.object({ assetId: z.string().min(3).max(128) }),
    },
    async ({ assetId }) => {
      try { return textResult(await traceAsset(env.DB, identity.ownerId, assetId)); }
      catch (error) { return textError(error); }
    },
  );

  server.registerTool(
    'publication_reconcile',
    {
      description: 'Report owner-registered publications without source links, assets without publication links, and unresolved rights statuses. Does not infer ownership or grant permission. Read-only.',
      inputSchema: z.object({}),
    },
    async () => {
      try { return textResult(await reconcileOwner(env.DB, identity.ownerId)); }
      catch (error) { return textError(error); }
    },
  );

  server.registerTool(
    'provenance_export',
    {
      description: 'Export all private owner records as versioned JSONL for portability and backup. Read-only.',
      inputSchema: z.object({}),
    },
    async () => {
      try {
        const jsonl = await exportOwnerRecords(env.DB, identity.ownerId);
        return { content: [{ type: 'text', text: jsonl }] };
      } catch (error) { return textError(error); }
    },
  );

  if (identity.canWrite) {
    server.registerTool(
      'asset_register',
      {
        description: 'Register an owner-owned original asset. Only invoke after the owner explicitly requests registration. Rights status defaults to unknown; this tool does not establish ownership or licence clearance.',
        inputSchema: z.object({
          assetId: z.string().min(3).max(128).optional(),
          name: z.string().min(1).max(240),
          assetType: z.string().min(2).max(32),
          sourceRef: z.string().max(1024).optional(),
          sourceVersion: z.string().max(240).optional(),
          sha256: z.string().regex(/^[a-fA-F0-9]{64}$/).optional(),
        }),
      },
      async (input) => {
        try {
          const assetId = input.assetId || 'AST-' + crypto.randomUUID();
          return textResult(await registerAsset(env.DB, identity.ownerId, { ...input, assetId }));
        } catch (error) { return textError(error); }
      },
    );

    server.registerTool(
      'publication_register',
      {
        description: 'Register an owner-confirmed YouTube publication URL and optionally link it to an existing asset. Only invoke after the owner explicitly asks to register this exact publication. Does not copy YouTube API metadata into durable storage.',
        inputSchema: z.object({
          url: z.string().url().max(1024),
          ownerConfirmed: z.literal(true),
          assetId: z.string().min(3).max(128).optional(),
          title: z.string().max(240).optional(),
          publishedAt: z.string().max(64).optional(),
        }),
      },
      async (input) => {
        try { return textResult(await registerPublication(env.DB, identity.ownerId, input)); }
        catch (error) { return textError(error); }
      },
    );

    server.registerTool(
      'derivative_register',
      {
        description: 'Register a new asset derived from an existing source asset and record the derivative relationship. Only invoke after the owner explicitly requests registration.',
        inputSchema: z.object({
          sourceAssetId: z.string().min(3).max(128),
          assetId: z.string().min(3).max(128).optional(),
          name: z.string().min(1).max(240),
          assetType: z.string().min(2).max(32),
          sourceRef: z.string().max(1024).optional(),
          sourceVersion: z.string().max(240).optional(),
          sha256: z.string().regex(/^[a-fA-F0-9]{64}$/).optional(),
        }),
      },
      async ({ sourceAssetId, ...input }) => {
        try {
          const assetId = input.assetId || 'AST-' + crypto.randomUUID();
          return textResult(await registerDerivative(env.DB, identity.ownerId, sourceAssetId, { ...input, assetId }));
        } catch (error) { return textError(error); }
      },
    );

    server.registerTool(
      'rights_evidence_register',
      {
        description: 'Attach owner-supplied rights or licence evidence to an asset. This records evidence only and does not determine legal ownership or clear rights.',
        inputSchema: z.object({
          assetId: z.string().min(3).max(128),
          evidenceRef: z.string().min(1).max(1024),
          status: z.enum(['supporting', 'pending_review', 'disputed', 'rejected']),
          notes: z.string().max(2000).optional(),
        }),
      },
      async (input) => {
        try { return textResult(await registerRightsEvidence(env.DB, identity.ownerId, input)); }
        catch (error) { return textError(error); }
      },
    );

    server.registerTool(
      'provenance_delete_all',
      {
        description: 'Permanently delete all private asset, publication, relationship, rights-evidence and audit records for the authenticated owner. Only invoke after the owner explicitly requests deletion and supplies confirmDelete=true. This cannot be undone.',
        inputSchema: z.object({ confirmDelete: z.literal(true) }),
      },
      async ({ confirmDelete }) => {
        try { return textResult(await deleteOwnerRecords(env.DB, identity.ownerId, confirmDelete)); }
        catch (error) { return textError(error); }
      },
    );
  }

  return server;
}

const mcpHandler = createMcpHandler(createServer);

export default new OAuthProvider({
  apiRoute: '/mcp',
  apiHandler: {
    fetch(request, bindings, ctx) {
      return mcpHandler(request, bindings, ctx);
    },
  },
  defaultHandler: {
    fetch(request, bindings) {
      return handleAuthRequest(request, bindings);
    },
  },
  authorizeEndpoint: '/authorize',
  tokenEndpoint: '/token',
  clientRegistrationEndpoint: '/register',
  resourceMetadata: { resource: env.MCP_RESOURCE },
});
