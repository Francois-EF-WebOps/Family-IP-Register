const POLICY_VERSION = '2026-12-22';
const STATE_COOKIE = '__Host-mcp-state';
const CSRF_COOKIE = '__Host-mcp-csrf';
const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_WINDOW_SECONDS = 900;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function readCookies(request) {
  const header = request.headers.get('Cookie') || '';
  return Object.fromEntries(header.split(';').map((part) => {
    const index = part.indexOf('=');
    if (index < 0) return ['', ''];
    return [part.slice(0, index).trim(), part.slice(index + 1).trim()];
  }).filter(([key]) => key));
}

function cookie(name, value, maxAge = 600) {
  return name + '=' + value + '; HttpOnly; Secure; Path=/; SameSite=Lax; Max-Age=' + maxAge;
}

function clearCookie(name) {
  return name + '=; HttpOnly; Secure; Path=/; SameSite=Lax; Max-Age=0';
}

function htmlResponse(html, status = 200, headers = []) {
  const responseHeaders = new Headers({
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  });
  for (const [key, value] of headers) responseHeaders.append(key, value);
  return new Response(html, { status, headers: responseHeaders });
}

function authorizationPage(clientName, state, csrf) {
  const safeName = escapeHtml(clientName || 'Unknown MCP client');
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Authorize Creative Asset Provenance</title>' +
    '<style>body{font:16px system-ui;max-width:620px;margin:4vh auto;padding:24px;line-height:1.5}' +
    'form{border:1px solid #bbb;border-radius:12px;padding:20px}label{display:block;margin:16px 0}' +
    'input[type=password]{box-sizing:border-box;width:100%;padding:12px;margin-top:6px}' +
    'button{padding:12px 18px}small{color:#555}</style></head><body>' +
    '<h1>Authorize an AI client</h1><p><strong>' + safeName + '</strong> is requesting access to your private creative asset register.</p>' +
    '<form method="post" action="/authorize">' +
    '<input type="hidden" name="state" value="' + state + '">' +
    '<input type="hidden" name="csrf_token" value="' + csrf + '">' +
    '<label>Owner passphrase<input type="password" name="passphrase" minlength="32" maxlength="256" autocomplete="current-password" required></label>' +
    '<label><input type="checkbox" name="grant_write" value="yes"> Allow this client to register and modify assets, publications, rights evidence and derivatives, and delete my records.</label>' +
    '<label><input type="checkbox" name="policy_ack" value="yes" required> I have read and accept the <a href="/privacy" target="_blank" rel="noopener">Privacy Notice</a> and <a href="/terms" target="_blank" rel="noopener">Terms</a>.</label>' +
    '<button type="submit">Authorize this client</button></form>' +
    '<p><small>Read access is granted by default. Write access is optional and must be explicitly selected. You can revoke a client by revoking its OAuth grant.</small></p>' +
    '</body></html>';
}

function privacyPage() {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Privacy Notice</title></head><body>' +
    '<h1>Creative Asset Provenance — Privacy Notice</h1>' +
    '<p>Version ' + POLICY_VERSION + '. This is a private, single-owner service operated for the owner of the Family-IP-Register project.</p>' +
    '<h2>Information accessed</h2><p>Version 0.1 accesses public YouTube channel and public uploads metadata through YouTube Data API v3. API responses are previewed live and are not persisted by this version. The service does not download or store YouTube audiovisual content.</p>' +
    '<h2>Information stored</h2><p>Cloudflare D1 stores owner-entered asset names, types, source references, optional SHA-256 hashes, owner-confirmed YouTube publication references, asset relationships, rights-evidence references and audit events. Original audio, video and image files remain in the owner\'s existing storage and are not copied into this service.</p>' +
    '<h2>Access and sharing</h2><p>Private records are available only to AI clients explicitly authorized by the owner through the OAuth approval flow. Read access is the default; write access is separately selected. When the owner requests a YouTube preview, the returned public metadata is sent to that authorized AI client for processing under that client provider\'s own terms. The service does not sell data or provide it to advertisers.</p>' +
    '<h2>Retention and deletion</h2><p>The owner may export records or invoke the explicit delete-all operation. OAuth grants can be revoked. Deleting the owner records removes assets, publication links, rights evidence, relationships and audit events from the service. Cloudflare may retain infrastructure logs under its own policies.</p>' +
    '<h2>Third-party services</h2><p>The service is hosted on Cloudflare and uses YouTube Data API services. See the <a href="https://policies.google.com/privacy">Google Privacy Policy</a> and <a href="https://www.youtube.com/t/terms">YouTube Terms of Service</a>.</p>' +
    '<p>Contact and source code: <a href="https://github.com/Francois-EF-WebOps/Family-IP-Register">Family-IP-Register</a>.</p></body></html>';
}

function termsPage() {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Terms</title></head><body>' +
    '<h1>Creative Asset Provenance — Terms</h1>' +
    '<p>This private service is provided for the owner\'s own creative asset management. It is not a rights-clearance service, legal service, distributor or backup of original media.</p>' +
    '<p>The owner remains responsible for the accuracy of supplied asset records, publication references, licences and rights evidence. AI-generated suggestions do not establish ownership or permission.</p>' +
    '<p>Use of YouTube API Services is subject to the <a href="https://www.youtube.com/t/terms">YouTube Terms of Service</a> and <a href="https://developers.google.com/youtube/terms/developer-policies">YouTube API Services Developer Policies</a>.</p>' +
    '<p>Do not use this service to download YouTube videos, evade access restrictions or infringe third-party rights.</p></body></html>';
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function verifyOwnerPassphrase(candidate, expected) {
  if (typeof candidate !== 'string' || candidate.length < 32 || candidate.length > 256) return false;
  if (typeof expected !== 'string' || expected.length < 32 || expected.length > 256) return false;
  const left = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(candidate));
  const right = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(expected));
  const a = new Uint8Array(left);
  const b = new Uint8Array(right);
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a[index] ^ b[index];
  return difference === 0;
}

async function isRateLimited(request, env) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const key = 'auth:failed:' + await sha256Hex(ip);
  const current = await env.OAUTH_KV.get(key, 'json') || { count: 0 };
  return { limited: current.count >= MAX_LOGIN_ATTEMPTS, key, current };
}

export async function handleAuthRequest(request, env) {
  const url = new URL(request.url);

  if (request.method === 'GET' && url.pathname === '/privacy') return htmlResponse(privacyPage());
  if (request.method === 'GET' && url.pathname === '/terms') return htmlResponse(termsPage());
  if (request.method === 'GET' && url.pathname === '/health') {
    return Response.json({ status: 'ok', service: 'creative-asset-provenance', version: '0.1.0' });
  }

  if (url.pathname === '/authorize' && request.method === 'GET') {
    let authRequest;
    try {
      authRequest = await env.OAUTH_PROVIDER.parseAuthRequest(request);
    } catch (error) {
      if (error?.redirectTo) return Response.redirect(error.redirectTo, 302);
      return new Response('Invalid OAuth authorization request.', { status: 400 });
    }
    if (!authRequest?.clientId) return new Response('Missing OAuth client identity.', { status: 400 });
    const client = await env.OAUTH_PROVIDER.lookupClient(authRequest.clientId);
    const state = crypto.randomUUID();
    const csrf = crypto.randomUUID();
    await env.OAUTH_KV.put('auth:state:' + state, JSON.stringify({ authRequest, csrf }), { expirationTtl: 600 });
    return htmlResponse(authorizationPage(client?.clientName || 'Unknown MCP client', state, csrf), 200, [
      ['Set-Cookie', cookie(STATE_COOKIE, state)],
      ['Set-Cookie', cookie(CSRF_COOKIE, csrf)],
    ]);
  }

  if (url.pathname === '/authorize' && request.method === 'POST') {
    const form = await request.formData();
    const state = String(form.get('state') || '');
    const csrf = String(form.get('csrf_token') || '');
    const cookies = readCookies(request);
    if (!state || state !== cookies[STATE_COOKIE] || !csrf || csrf !== cookies[CSRF_COOKIE]) {
      return new Response('Invalid or expired authorization state.', { status: 400 });
    }

    const stored = await env.OAUTH_KV.get('auth:state:' + state, 'json');
    if (!stored || stored.csrf !== csrf || !stored.authRequest?.clientId) {
      return new Response('Invalid or expired authorization state.', { status: 400 });
    }
    if (form.get('policy_ack') !== 'yes') {
      return new Response('You must accept the Privacy Notice and Terms.', { status: 400 });
    }

    const limit = await isRateLimited(request, env);
    if (limit.limited) return new Response('Too many failed attempts. Try again later.', { status: 429 });

    const passphraseValid = await verifyOwnerPassphrase(String(form.get('passphrase') || ''), env.OWNER_PASSPHRASE);
    if (!passphraseValid) {
      await env.OAUTH_KV.put(limit.key, JSON.stringify({ count: limit.current.count + 1 }), {
        expirationTtl: LOGIN_WINDOW_SECONDS,
      });
      return new Response('Invalid passphrase. Restart the authorization flow and try again.', { status: 401 });
    }

    const ownerId = env.OWNER_ID;
    if (typeof ownerId !== 'string' || !ownerId.trim()) {
      return new Response('Owner identity is not configured.', { status: 503 });
    }

    await env.OAUTH_KV.delete(limit.key);
    await env.OAUTH_KV.delete('auth:state:' + state);
    await env.OAUTH_KV.put('privacy:accepted:' + ownerId, JSON.stringify({
      policyVersion: POLICY_VERSION,
      acceptedAt: new Date().toISOString(),
    }));

    const grantWrite = form.get('grant_write') === 'yes';
    const scopes = Array.isArray(stored.authRequest.scope) ? stored.authRequest.scope : [];
    const { redirectTo } = await env.OAUTH_PROVIDER.completeAuthorization({
      request: stored.authRequest,
      userId: ownerId,
      metadata: { label: 'Owner' },
      scope: scopes,
      props: { ownerId, canWrite: grantWrite },
    });

    const headers = new Headers({ Location: redirectTo });
    headers.append('Set-Cookie', clearCookie(STATE_COOKIE));
    headers.append('Set-Cookie', clearCookie(CSRF_COOKIE));
    return new Response(null, { status: 302, headers });
  }

  return new Response('Not found.', { status: 404 });
}
