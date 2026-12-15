import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import {
  GH_SESSION_COOKIE_NAME,
  GH_STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  deleteGitHubSession,
  getGitHubSession,
  getRedirectUri,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  saveGitHubSession,
} from './oauthHelpers.ts';
import { inspectArchiveOnServer } from './archiveService.ts';
import { sanitizeArtifactFilename, storeServerArtifact } from './artifactStore.ts';
import { analyzeBuildLogs } from './githubDiagnosis.ts';
import { assertSafeExternalUrl } from './webBrowserService.ts';

const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const GITHUB_DEVICE_CODE_URL = 'https://github.com/login/device/code';
const GITHUB_API_BASE = 'https://api.github.com';
const GITHUB_API_VERSION = '2022-11-28';
const GITHUB_DEFAULT_SCOPES = 'repo workflow read:user read:org';

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

export interface GitHubRateLimitInfo {
  limit: number;
  remaining: number;
  resetAt: number;
  used: number;
}

export interface GitHubRestResponse<T = unknown> {
  ok: boolean;
  status: number;
  data: T;
  scopes: string[];
  rateLimit: GitHubRateLimitInfo | null;
  nextPage: number | null;
  lastPage: number | null;
  error?: string;
}

function parseScopesHeader(header: string | null): string[] {
  if (!header) return [];
  return header
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseRateLimit(headers: Headers): GitHubRateLimitInfo | null {
  const limit = Number(headers.get('x-ratelimit-limit'));
  const remaining = Number(headers.get('x-ratelimit-remaining'));
  const reset = Number(headers.get('x-ratelimit-reset'));
  const used = Number(headers.get('x-ratelimit-used') || 0);
  if (!Number.isFinite(limit) || !Number.isFinite(remaining)) return null;
  return {
    limit,
    remaining,
    resetAt: Number.isFinite(reset) ? reset * 1000 : Date.now() + 3600_000,
    used: Number.isFinite(used) ? used : 0,
  };
}

function parsePaginationLinkHeader(linkHeader: string | null): {
  nextPage: number | null;
  lastPage: number | null;
} {
  if (!linkHeader) return { nextPage: null, lastPage: null };
  let nextPage: number | null = null;
  let lastPage: number | null = null;
  for (const part of linkHeader.split(',')) {
    const urlMatch = part.match(/<([^>]+)>/);
    const relMatch = part.match(/rel=["']?([^"']+)["']?/);
    if (!urlMatch || !relMatch) continue;
    try {
      const parsed = new URL(urlMatch[1]);
      const p = Number(parsed.searchParams.get('page'));
      if (!Number.isFinite(p)) continue;
      if (relMatch[1] === 'next') nextPage = p;
      if (relMatch[1] === 'last') lastPage = p;
    } catch {
      // ignore invalid link
    }
  }
  return { nextPage, lastPage };
}

function sanitizeGitHubPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith('/')) {
    throw new Error('GitHub API path must start with "/".');
  }
  if (trimmed.includes('://') || trimmed.startsWith('//') || trimmed.includes('..')) {
    throw new Error('Unsafe GitHub API path rejected.');
  }
  return trimmed;
}

export async function executeGitHubRestWithToken<T = unknown>(params: {
  token: string;
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  body?: unknown;
  accept?: string;
}): Promise<GitHubRestResponse<T>> {
  const cleanPath = sanitizeGitHubPath(params.path);
  const method = params.method || 'GET';
  const url = `${GITHUB_API_BASE}${cleanPath}`;

  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${params.token}`,
          Accept: params.accept || 'application/vnd.github+json',
          'X-GitHub-Api-Version': GITHUB_API_VERSION,
          'User-Agent': 'AetherNet-AI-Workspace',
          ...(params.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
      });

      if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < 2) {
        await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
        continue;
      }

      const scopes = parseScopesHeader(res.headers.get('x-oauth-scopes'));
      const rateLimit = parseRateLimit(res.headers);
      const { nextPage, lastPage } = parsePaginationLinkHeader(res.headers.get('link'));

      if (res.status === 204) {
        return {
          ok: true,
          status: 204,
          data: null as T,
          scopes,
          rateLimit,
          nextPage,
          lastPage,
        };
      }

      const text = await res.text();
      let parsed: unknown = text;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        // plain text payload
      }

      if (!res.ok) {
        const msg =
          parsed && typeof parsed === 'object' && 'message' in parsed
            ? String((parsed as { message?: unknown }).message || `HTTP ${res.status}`)
            : `GitHub API error (${res.status})`;
        return {
          ok: false,
          status: res.status,
          data: parsed as T,
          scopes,
          rateLimit,
          nextPage,
          lastPage,
          error: msg,
        };
      }

      return {
        ok: true,
        status: res.status,
        data: parsed as T,
        scopes,
        rateLimit,
        nextPage,
        lastPage,
      };
    } catch (err) {
      lastErr = err;
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
      }
    }
  }

  return {
    ok: false,
    status: 500,
    data: null as T,
    scopes: [],
    rateLimit: null,
    nextPage: null,
    lastPage: null,
    error: lastErr instanceof Error ? lastErr.message : 'GitHub network request failed',
  };
}

/**
 * Official authenticated GitHub redirect download flow:
 * 1) Request api.github.com with Bearer token and `redirect: 'manual'`.
 * 2) When GitHub replies 302/301 with signed Location URL (e.g. objects.githubusercontent.com / pipelinesghubeus),
 *    validate Location URL via SSRF guard and fetch it WITHOUT the Authorization header.
 */
export async function downloadGitHubRedirectBinary(params: {
  token: string;
  apiPath: string;
  accept?: string;
}): Promise<{ ok: boolean; status: number; buffer?: Buffer; contentType?: string; error?: string }> {
  const cleanPath = sanitizeGitHubPath(params.apiPath);
  const apiUrl = `${GITHUB_API_BASE}${cleanPath}`;

  const firstRes = await fetch(apiUrl, {
    method: 'GET',
    redirect: 'manual',
    headers: {
      Authorization: `Bearer ${params.token}`,
      Accept: params.accept || 'application/vnd.github+json',
      'X-GitHub-Api-Version': GITHUB_API_VERSION,
      'User-Agent': 'AetherNet-AI-Workspace',
    },
  });

  if (firstRes.status === 301 || firstRes.status === 302 || firstRes.status === 307 || firstRes.status === 308) {
    const location = firstRes.headers.get('location');
    if (!location) {
      return { ok: false, status: 500, error: 'GitHub redirect missing Location header.' };
    }
    const safeUrl = await assertSafeExternalUrl(location);
    if (safeUrl.protocol !== 'https:') {
      return { ok: false, status: 400, error: 'Unsafe non-HTTPS redirect host rejected.' };
    }
    // Fetch signed download URL WITHOUT leaking Authorization header
    const dlRes = await fetch(safeUrl.toString(), {
      method: 'GET',
      headers: {
        'User-Agent': 'AetherNet-AI-Workspace',
      },
    });
    if (!dlRes.ok) {
      return {
        ok: false,
        status: dlRes.status,
        error: `Download host returned HTTP ${dlRes.status}`,
      };
    }
    const buffer = Buffer.from(await dlRes.arrayBuffer());
    return {
      ok: true,
      status: 200,
      buffer,
      contentType: dlRes.headers.get('content-type') || 'application/octet-stream',
    };
  }

  if (!firstRes.ok) {
    const errText = await firstRes.text();
    let msg = `GitHub download failed (${firstRes.status})`;
    try {
      const parsed = JSON.parse(errText) as { message?: string };
      if (parsed?.message) msg = parsed.message;
    } catch {
      // keep fallback
    }
    return { ok: false, status: firstRes.status, error: msg };
  }

  const buffer = Buffer.from(await firstRes.arrayBuffer());
  return {
    ok: true,
    status: 200,
    buffer,
    contentType: firstRes.headers.get('content-type') || 'application/octet-stream',
  };
}

function resolveCookieOrTestToken(req: Request): {
  sessionId?: string;
  token: string | null;
  authMethod?: 'oauth' | 'device_flow' | 'pat';
} {
  const sid = req.cookies?.[GH_SESSION_COOKIE_NAME] as string | undefined;
  const session = getGitHubSession(sid);
  if (session) {
    return { sessionId: sid, token: session.accessToken, authMethod: session.authMethod };
  }
  return { sessionId: sid, token: null };
}

function verifyMutationOrigin(req: Request, res: Response): boolean {
  // Allow same-origin cookies when Origin header is present and matches expected APP_URL / Host.
  // If called from non-browser tool/curl without Origin, require X-Requested-With header? Wait: browsers always send Origin on POST fetch.
  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] ? String(req.headers['x-forwarded-host']) : req.headers.host;
  const proto = req.headers['x-forwarded-proto'] ? String(req.headers['x-forwarded-proto']) : req.protocol;
  if (!origin) {
    // Allow direct server-to-server / Node test runner requests only if Sec-Fetch-Site isn't cross-site
    const secFetch = req.headers['sec-fetch-site'];
    if (secFetch === 'cross-site') {
      res.status(403).json({ error: 'Forbidden cross-site request' });
      return false;
    }
    return true;
  }
  if (!isAllowedRequestOrigin(origin, host, proto)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return false;
  }
  return true;
}

export function registerGitHubRoutes(app: Express): void {
  // 1. Official GitHub OAuth 2.0 Authorization URL
  app.get('/api/github/auth/url', (req: Request, res: Response) => {
    const clientId = process.env['GITHUB_CLIENT_ID']?.trim();
    if (!clientId) {
      res.status(400).json({
        configured: false,
        error: 'GITHUB_CLIENT_ID is not configured in Settings > Secrets.',
      });
      return;
    }

    const requestedScope =
      typeof req.query['scope'] === 'string' && req.query['scope'].trim()
        ? req.query['scope'].trim()
        : GITHUB_DEFAULT_SCOPES;

    const { state, nonce } = createOAuthState();
    res.cookie(GH_STATE_COOKIE_NAME, nonce, {
      ...STATE_COOKIE_OPTIONS,
      maxAge: 10 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: getRedirectUri('/auth/callback'),
      scope: requestedScope,
      state,
      allow_signup: 'true',
    });

    res.json({
      configured: true,
      url: `${GITHUB_AUTHORIZE_URL}?${params.toString()}`,
      callbackUrl: getRedirectUri('/auth/callback'),
    });
  });

  // 2. Official GitHub OAuth Callback (both /auth/callback and /auth/callback/)
  app.get(['/auth/callback', '/auth/callback/'], async (req: Request, res: Response) => {
    const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const errorDescription =
      typeof req.query['error_description'] === 'string' ? req.query['error_description'] : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const stateNonce = req.cookies?.[GH_STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(GH_STATE_COOKIE_NAME, STATE_COOKIE_OPTIONS);

    if (error || !code || !consumeOAuthState(state, stateNonce)) {
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, errorDescription || error || 'Invalid or expired OAuth state'));
      return;
    }

    const clientId = process.env['GITHUB_CLIENT_ID']?.trim() || '';
    const clientSecret = process.env['GITHUB_CLIENT_SECRET']?.trim() || '';
    if (!clientId || !clientSecret) {
      res
        .status(500)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'GitHub OAuth client credentials are not configured on the server.'));
      return;
    }

    try {
      const tokenResp = await fetch(GITHUB_TOKEN_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: getRedirectUri('/auth/callback'),
        }),
      });

      const tokenData = (await tokenResp.json()) as {
        access_token?: string;
        scope?: string;
        error?: string;
        error_description?: string;
      };

      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(tokenData.error_description || tokenData.error || 'Token exchange failed');
      }

      // Fetch authenticated user profile & confirmed scopes
      const userCheck = await executeGitHubRestWithToken<{ login?: string }>({
        token: tokenData.access_token,
        path: '/user',
      });

      const sessionId = crypto.randomBytes(32).toString('hex');
      const scopes =
        userCheck.scopes.length > 0
          ? userCheck.scopes
          : (tokenData.scope || '').split(/[\s,]+/).filter(Boolean);

      saveGitHubSession(sessionId, {
        accessToken: tokenData.access_token,
        authMethod: 'oauth',
        scopes,
        username: userCheck.ok ? userCheck.data?.login : undefined,
      });

      res.cookie(GH_SESSION_COOKIE_NAME, sessionId, {
        ...BASE_COOKIE_OPTIONS,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
      res.type('html').send(renderOAuthCallbackHtml(true));
    } catch (err) {
      console.error('GitHub OAuth callback error:', err);
      res
        .status(500)
        .type('html')
        .send(renderOAuthCallbackHtml(false, err instanceof Error ? err.message : 'Token exchange failed'));
    }
  });

  // 3. GitHub Device Flow (for OAuth Apps with Device Flow enabled / no callback needed)
  app.post('/api/github/auth/device/start', async (req: Request, res: Response) => {
    if (!verifyMutationOrigin(req, res)) return;
    const bodyClientId =
      typeof req.body?.clientId === 'string' && req.body.clientId.trim()
        ? req.body.clientId.trim()
        : process.env['GITHUB_CLIENT_ID']?.trim();
    if (!bodyClientId) {
      res.status(400).json({ error: 'GITHUB_CLIENT_ID is required to start GitHub Device Flow.' });
      return;
    }

    try {
      const ghRes = await fetch(GITHUB_DEVICE_CODE_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          client_id: bodyClientId,
          scope: GITHUB_DEFAULT_SCOPES,
        }),
      });
      const data = await ghRes.json();
      if (!ghRes.ok) {
        res.status(ghRes.status).json(data);
        return;
      }
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to start Device Flow' });
    }
  });

  app.post('/api/github/auth/device/poll', async (req: Request, res: Response) => {
    if (!verifyMutationOrigin(req, res)) return;
    const clientId =
      typeof req.body?.clientId === 'string' && req.body.clientId.trim()
        ? req.body.clientId.trim()
        : process.env['GITHUB_CLIENT_ID']?.trim();
    const deviceCode = typeof req.body?.deviceCode === 'string' ? req.body.deviceCode.trim() : '';

    if (!clientId || !deviceCode) {
      res.status(400).json({ error: 'clientId and deviceCode are required.' });
      return;
    }

    try {
      const tokenResp = await fetch(GITHUB_TOKEN_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          client_id: clientId,
          device_code: deviceCode,
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        }),
      });
      const tokenData = (await tokenResp.json()) as {
        access_token?: string;
        scope?: string;
        error?: string;
        error_description?: string;
      };
      if (!tokenData.access_token) {
        res.json({
          connected: false,
          pending: tokenData.error === 'authorization_pending' || tokenData.error === 'slow_down',
          error: tokenData.error,
          errorDescription: tokenData.error_description,
        });
        return;
      }

      const userCheck = await executeGitHubRestWithToken<{ login?: string }>({
        token: tokenData.access_token,
        path: '/user',
      });

      const sessionId = crypto.randomBytes(32).toString('hex');
      const scopes =
        userCheck.scopes.length > 0
          ? userCheck.scopes
          : (tokenData.scope || '').split(/[\s,]+/).filter(Boolean);

      saveGitHubSession(sessionId, {
        accessToken: tokenData.access_token,
        authMethod: 'device_flow',
        scopes,
        username: userCheck.ok ? userCheck.data?.login : undefined,
      });

      res.cookie(GH_SESSION_COOKIE_NAME, sessionId, {
        ...BASE_COOKIE_OPTIONS,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      res.json({
        connected: true,
        username: userCheck.ok ? userCheck.data?.login : undefined,
        scopes,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Device polling failed' });
    }
  });

  // 4. Server-held Token / Fine-Grained PAT Authentication (never saved in browser localStorage)
  app.post('/api/github/auth/pat', async (req: Request, res: Response) => {
    if (!verifyMutationOrigin(req, res)) return;
    const rawToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (!rawToken) {
      res.status(400).json({ ok: false, error: 'GitHub token is required.' });
      return;
    }

    const userRes = await executeGitHubRestWithToken<{
      login?: string;
      name?: string;
      avatar_url?: string;
      html_url?: string;
      public_repos?: number;
      total_private_repos?: number;
      owned_private_repos?: number;
    }>({
      token: rawToken,
      path: '/user',
    });

    if (!userRes.ok || !userRes.data?.login) {
      res.status(userRes.status === 401 || userRes.status === 403 ? userRes.status : 400).json({
        ok: false,
        error: userRes.error || 'Invalid or revoked GitHub token.',
      });
      return;
    }

    const sessionId = crypto.randomBytes(32).toString('hex');
    saveGitHubSession(sessionId, {
      accessToken: rawToken,
      authMethod: 'pat',
      scopes: userRes.scopes,
      username: userRes.data.login,
    });

    res.cookie(GH_SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    // Never return rawToken back to client! Return only account metadata and scopes.
    res.json({
      ok: true,
      connected: true,
      authMethod: 'pat',
      scopes: userRes.scopes,
      rateLimit: userRes.rateLimit,
      user: {
        login: userRes.data.login,
        name: userRes.data.name,
        avatarUrl: userRes.data.avatar_url,
        htmlUrl: userRes.data.html_url,
        publicRepos: userRes.data.public_repos,
        privateRepos: userRes.data.total_private_repos ?? userRes.data.owned_private_repos,
      },
    });
  });

  // 5. Auth Status & Permission Inspection (never exposes token)
  app.get('/api/github/auth/status', async (req: Request, res: Response) => {
    const oauthConfigured = Boolean(process.env['GITHUB_CLIENT_ID'] && process.env['GITHUB_CLIENT_SECRET']);
    const clientIdConfigured = Boolean(process.env['GITHUB_CLIENT_ID']);
    const { sessionId, token, authMethod } = resolveCookieOrTestToken(req);

    if (!token) {
      res.json({
        connected: false,
        oauthConfigured,
        clientIdConfigured,
        callbackUrl: getRedirectUri('/auth/callback'),
      });
      return;
    }

    const userRes = await executeGitHubRestWithToken<{
      login?: string;
      name?: string;
      avatar_url?: string;
      html_url?: string;
      public_repos?: number;
      total_private_repos?: number;
      owned_private_repos?: number;
      plan?: { name?: string };
    }>({
      token,
      path: '/user',
    });

    if (!userRes.ok) {
      if (userRes.status === 401) {
        deleteGitHubSession(sessionId);
        res.clearCookie(GH_SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
      }
      res.json({
        connected: false,
        revokedOrExpired: userRes.status === 401,
        error: userRes.error,
        oauthConfigured,
        clientIdConfigured,
        callbackUrl: getRedirectUri('/auth/callback'),
      });
      return;
    }

    res.json({
      connected: true,
      authMethod,
      oauthConfigured,
      clientIdConfigured,
      callbackUrl: getRedirectUri('/auth/callback'),
      scopes: userRes.scopes,
      rateLimit: userRes.rateLimit,
      user: {
        login: userRes.data.login,
        name: userRes.data.name,
        avatarUrl: userRes.data.avatar_url,
        htmlUrl: userRes.data.html_url,
        publicRepos: userRes.data.public_repos,
        privateRepos: userRes.data.total_private_repos ?? userRes.data.owned_private_repos,
        plan: userRes.data.plan?.name,
      },
    });
  });

  // 6. Logout / Disconnect
  app.post('/api/github/auth/logout', (req: Request, res: Response) => {
    if (!verifyMutationOrigin(req, res)) return;
    const sid = req.cookies?.[GH_SESSION_COOKIE_NAME] as string | undefined;
    deleteGitHubSession(sid);
    res.clearCookie(GH_SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
    res.json({ ok: true });
  });

  // 7. Authenticated GitHub REST API Proxy
  app.post('/api/github/rest', async (req: Request, res: Response) => {
    if (!verifyMutationOrigin(req, res)) return;
    const { token } = resolveCookieOrTestToken(req);
    if (!token) {
      res.status(401).json({ ok: false, error: 'GitHub session not connected or expired.' });
      return;
    }

    const { method, path: apiPath, body, accept } = req.body as {
      method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
      path?: string;
      body?: unknown;
      accept?: string;
    };

    if (!apiPath || typeof apiPath !== 'string') {
      res.status(400).json({ ok: false, error: 'API path is required.' });
      return;
    }

    try {
      const result = await executeGitHubRestWithToken({
        token,
        method: method || 'GET',
        path: apiPath,
        body,
        accept,
      });
      res.status(result.ok ? 200 : result.status).json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Invalid GitHub API request',
      });
    }
  });

  // 8. Authenticated GitHub GraphQL Proxy
  app.post('/api/github/graphql', async (req: Request, res: Response) => {
    if (!verifyMutationOrigin(req, res)) return;
    const { token } = resolveCookieOrTestToken(req);
    if (!token) {
      res.status(401).json({ ok: false, error: 'GitHub session not connected or expired.' });
      return;
    }

    const { query, variables } = req.body as { query?: string; variables?: Record<string, unknown> };
    if (!query || typeof query !== 'string') {
      res.status(400).json({ ok: false, error: 'GraphQL query is required.' });
      return;
    }

    try {
      const ghRes = await fetch('https://api.github.com/graphql', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'User-Agent': 'AetherNet-AI-Workspace',
        },
        body: JSON.stringify({ query, variables: variables ?? {} }),
      });
      const json = await ghRes.json();
      res.status(ghRes.status).json(json);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'GraphQL request failed' });
    }
  });

  // 9. Official Authenticated Artifact Download (streams bytes & handles 302 redirect safely)
  app.get('/api/github/artifacts/download', async (req: Request, res: Response) => {
    const { token } = resolveCookieOrTestToken(req);
    if (!token) {
      res.status(401).json({ error: 'GitHub session required.' });
      return;
    }

    const owner = String(req.query['owner'] || '').trim();
    const repo = String(req.query['repo'] || '').trim();
    const artifactId = String(req.query['artifactId'] || '').trim();
    const artifactName = String(req.query['name'] || `artifact-${artifactId}`).trim();
    const inspect = req.query['inspect'] === '1';

    if (!owner || !repo || !/^\d+$/.test(artifactId)) {
      res.status(400).json({ error: 'Valid owner, repo, and numeric artifactId are required.' });
      return;
    }

    try {
      const apiPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/artifacts/${artifactId}/zip`;
      const dl = await downloadGitHubRedirectBinary({ token, apiPath });

      if (!dl.ok || !dl.buffer) {
        res.status(dl.status).json({ error: dl.error || 'Artifact download failed.' });
        return;
      }

      const safeZipName = sanitizeArtifactFilename(
        artifactName.toLowerCase().endsWith('.zip') ? artifactName : `${artifactName}.zip`
      );

      if (inspect) {
        const inspected = await inspectArchiveOnServer(dl.buffer, safeZipName);
        const stored = storeServerArtifact({
          name: safeZipName,
          buffer: dl.buffer,
          mimeType: 'application/zip',
          source: 'web_download',
        });
        const { buffer: _b, ...publicArtifact } = stored;
        res.json({
          ok: true,
          artifact: publicArtifact,
          tree: inspected.tree,
          entries: inspected.entries.map((e) => ({
            path: e.path,
            isDir: e.isDir,
            sizeBytes: e.sizeBytes,
          })),
        });
        return;
      }

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Length', String(dl.buffer.byteLength));
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeZipName.replace(/"/g, '_')}"; filename*=UTF-8''${encodeURIComponent(safeZipName)}`
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.send(dl.buffer);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Artifact download error' });
    }
  });

  // 10. Official Authenticated Release Asset Download (redirect-safe)
  app.get('/api/github/release-assets/download', async (req: Request, res: Response) => {
    const { token } = resolveCookieOrTestToken(req);
    if (!token) {
      res.status(401).json({ error: 'GitHub session required.' });
      return;
    }

    const owner = String(req.query['owner'] || '').trim();
    const repo = String(req.query['repo'] || '').trim();
    const assetId = String(req.query['assetId'] || '').trim();
    const assetName = String(req.query['name'] || `asset-${assetId}`).trim();

    if (!owner || !repo || !/^\d+$/.test(assetId)) {
      res.status(400).json({ error: 'Valid owner, repo, and numeric assetId are required.' });
      return;
    }

    try {
      const apiPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/assets/${assetId}`;
      const dl = await downloadGitHubRedirectBinary({
        token,
        apiPath,
        accept: 'application/octet-stream',
      });
      if (!dl.ok || !dl.buffer) {
        res.status(dl.status).json({ error: dl.error || 'Release asset download failed.' });
        return;
      }

      const safeName = sanitizeArtifactFilename(assetName);
      res.setHeader('Content-Type', dl.contentType || 'application/octet-stream');
      res.setHeader('Content-Length', String(dl.buffer.byteLength));
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeName.replace(/"/g, '_')}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(dl.buffer);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Asset download error' });
    }
  });

  // 10b. Repository Source Archive (ZIP / TAR.GZ) — kept strictly separate from Actions artifacts
  app.get('/api/github/source-archive/download', async (req: Request, res: Response) => {
    const { token } = resolveCookieOrTestToken(req);
    if (!token) {
      res.status(401).json({ error: 'GitHub session required.' });
      return;
    }

    const owner = String(req.query['owner'] || '').trim();
    const repo = String(req.query['repo'] || '').trim();
    const format = req.query['format'] === 'tar' ? 'tarball' : 'zipball';
    const ref = String(req.query['ref'] || 'HEAD').trim();

    if (!owner || !repo) {
      res.status(400).json({ error: 'owner and repo are required.' });
      return;
    }

    try {
      const apiPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${format}/${encodeURIComponent(ref)}`;
      const dl = await downloadGitHubRedirectBinary({ token, apiPath });
      if (!dl.ok || !dl.buffer) {
        res.status(dl.status).json({ error: dl.error || 'Source archive download failed.' });
        return;
      }

      const ext = format === 'tarball' ? 'tar.gz' : 'zip';
      const safeName = sanitizeArtifactFilename(`${repo}-${ref}.${ext}`);
      res.setHeader('Content-Type', format === 'tarball' ? 'application/gzip' : 'application/zip');
      res.setHeader('Content-Length', String(dl.buffer.byteLength));
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeName.replace(/"/g, '_')}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(dl.buffer);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Source archive download error' });
    }
  });

  // 11. Workflow Run / Job Logs Fetch + ZIP Extraction + Automated Failure Diagnosis
  app.get('/api/github/logs', async (req: Request, res: Response) => {
    const { token } = resolveCookieOrTestToken(req);
    if (!token) {
      res.status(401).json({ error: 'GitHub session required.' });
      return;
    }

    const owner = String(req.query['owner'] || '').trim();
    const repo = String(req.query['repo'] || '').trim();
    const runId = String(req.query['runId'] || '').trim();
    const jobId = String(req.query['jobId'] || '').trim();

    if (!owner || !repo || (!/^\d+$/.test(runId) && !/^\d+$/.test(jobId))) {
      res.status(400).json({ error: 'Valid owner, repo, and numeric runId or jobId are required.' });
      return;
    }

    try {
      if (/^\d+$/.test(jobId)) {
        const dl = await downloadGitHubRedirectBinary({
          token,
          apiPath: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/jobs/${jobId}/logs`,
        });
        if (!dl.ok || !dl.buffer) {
          res.status(dl.status).json({ error: dl.error || 'Failed to retrieve job logs.' });
          return;
        }
        const rawText = dl.buffer.toString('utf8');
        const diagnosis = analyzeBuildLogs(rawText);
        res.json({
          ok: true,
          kind: 'job',
          jobId: Number(jobId),
          rawText: rawText.slice(0, 350_000),
          truncated: rawText.length > 350_000,
          totalChars: rawText.length,
          files: [{ path: `job-${jobId}.log`, content: rawText.slice(0, 350_000) }],
          diagnosis,
        });
        return;
      }

      const dl = await downloadGitHubRedirectBinary({
        token,
        apiPath: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs/${runId}/logs`,
      });
      if (!dl.ok || !dl.buffer) {
        res.status(dl.status).json({ error: dl.error || 'Failed to retrieve workflow run logs.' });
        return;
      }

      const inspected = await inspectArchiveOnServer(dl.buffer, `run-${runId}-logs.zip`);
      const logFiles = inspected.entries
        .filter((e) => !e.isDir && e.buffer)
        .slice(0, 40)
        .map((e) => ({
          path: e.path,
          sizeBytes: e.sizeBytes,
          content: e.buffer!.toString('utf8').slice(0, 120_000),
        }));

      const combinedText = logFiles.map((f) => `=== ${f.path} ===\n${f.content}`).join('\n\n');
      const diagnosis = analyzeBuildLogs(combinedText);

      res.json({
        ok: true,
        kind: 'run',
        runId: Number(runId),
        files: logFiles,
        rawText: combinedText.slice(0, 350_000),
        truncated: combinedText.length > 350_000,
        diagnosis,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Log retrieval error' });
    }
  });

  // 12. Standalone Build Log Diagnosis Endpoint (usable for Android client logs too)
  app.post('/api/github/diagnose-logs', (req: Request, res: Response) => {
    const logText = typeof req.body?.logText === 'string' ? req.body.logText : '';
    if (!logText.trim()) {
      res.status(400).json({ ok: false, error: 'logText is required.' });
      return;
    }
    res.json({ ok: true, ...analyzeBuildLogs(logText) });
  });
}
