import { isCapacitorNativeApp } from '@/src/providers/base';
import { secureKeyStorage } from '@/src/storage/secureStorage';
import type { GitHubRateLimit, GitHubRestResult } from '@/src/services/github/types';

const NATIVE_TOKEN_KEY = 'github_access_token';
const GITHUB_API_BASE = 'https://api.github.com';
const GITHUB_API_VERSION = '2022-11-28';
const CACHE_TTL_MS = 20_000;

interface CacheEntry {
  expiresAt: number;
  result: GitHubRestResult<unknown>;
}

const getCache = new Map<string, CacheEntry>();

function parseScopes(header: string | null): string[] {
  if (!header) return [];
  return header
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseRateLimit(headers: Headers): GitHubRateLimit | null {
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

function parseLinkPages(link: string | null): { nextPage: number | null; lastPage: number | null } {
  if (!link) return { nextPage: null, lastPage: null };
  let nextPage: number | null = null;
  let lastPage: number | null = null;
  for (const part of link.split(',')) {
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
      // ignore invalid URL
    }
  }
  return { nextPage, lastPage };
}

export function clearGitHubApiCache(): void {
  getCache.clear();
}

export class GitHubApiClient {
  private lastRateLimit: GitHubRateLimit | null = null;
  private lastScopes: string[] = [];

  getLastRateLimit(): GitHubRateLimit | null {
    return this.lastRateLimit;
  }

  getLastScopes(): string[] {
    return this.lastScopes;
  }

  async getNativeToken(): Promise<string | null> {
    if (!isCapacitorNativeApp()) return null;
    return secureKeyStorage.loadNativeSecret(NATIVE_TOKEN_KEY);
  }

  async setNativeToken(token: string): Promise<void> {
    if (isCapacitorNativeApp()) {
      await secureKeyStorage.saveNativeSecret(NATIVE_TOKEN_KEY, token.trim());
    }
  }

  async clearNativeToken(): Promise<void> {
    if (isCapacitorNativeApp()) {
      await secureKeyStorage.deleteNativeSecret(NATIVE_TOKEN_KEY);
    }
  }

  async rest<T = unknown>(params: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    path: string;
    body?: unknown;
    accept?: string;
    skipCache?: boolean;
    signal?: AbortSignal;
  }): Promise<GitHubRestResult<T>> {
    const method = params.method || 'GET';
    const cacheKey = `${method}:${params.path}:${params.accept || ''}`;

    if (method === 'GET' && !params.skipCache) {
      const hit = getCache.get(cacheKey);
      if (hit && hit.expiresAt > Date.now()) {
        return hit.result as GitHubRestResult<T>;
      }
    } else if (method !== 'GET') {
      clearGitHubApiCache();
    }

    let result: GitHubRestResult<T>;

    if (isCapacitorNativeApp()) {
      const token = await this.getNativeToken();
      if (!token) {
        return {
          ok: false,
          status: 401,
          data: null as T,
          scopes: [],
          rateLimit: this.lastRateLimit,
          nextPage: null,
          lastPage: null,
          error: 'GitHub token not connected in Android Keystore.',
        };
      }
      result = await this.nativeRest<T>({ ...params, token, method });
    } else {
      const res = await fetch('/api/github/rest', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method,
          path: params.path,
          body: params.body,
          accept: params.accept,
        }),
        signal: params.signal,
      });
      result = (await res.json()) as GitHubRestResult<T>;
    }

    if (result.rateLimit) this.lastRateLimit = result.rateLimit;
    if (result.scopes && result.scopes.length > 0) this.lastScopes = result.scopes;

    if (method === 'GET' && result.ok) {
      getCache.set(cacheKey, {
        expiresAt: Date.now() + CACHE_TTL_MS,
        result: result as GitHubRestResult<unknown>,
      });
    }

    return result;
  }

  private async nativeRest<T>(params: {
    token: string;
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    path: string;
    body?: unknown;
    accept?: string;
    signal?: AbortSignal;
  }): Promise<GitHubRestResult<T>> {
    const url = `${GITHUB_API_BASE}${params.path}`;
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await fetch(url, {
        method: params.method,
        headers: {
          Authorization: `Bearer ${params.token}`,
          Accept: params.accept || 'application/vnd.github+json',
          'X-GitHub-Api-Version': GITHUB_API_VERSION,
          ...(params.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
        signal: params.signal,
      });

      if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < 2) {
        await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
        continue;
      }

      const scopes = parseScopes(res.headers.get('x-oauth-scopes'));
      const rateLimit = parseRateLimit(res.headers);
      const { nextPage, lastPage } = parseLinkPages(res.headers.get('link'));

      if (res.status === 204) {
        return { ok: true, status: 204, data: null as T, scopes, rateLimit, nextPage, lastPage };
      }

      const text = await res.text();
      let parsed: unknown = text;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        // non-JSON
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

      return { ok: true, status: res.status, data: parsed as T, scopes, rateLimit, nextPage, lastPage };
    }

    return {
      ok: false,
      status: 500,
      data: null as T,
      scopes: [],
      rateLimit: null,
      nextPage: null,
      lastPage: null,
      error: 'GitHub API network retry exhausted',
    };
  }

  /**
   * Streams binary downloads (artifacts, release assets, logs) with progress tracking
   * and safe redirect handling (never leaking Authorization to third-party storage hosts).
   */
  async downloadBinaryWithProgress(params: {
    webEndpointUrl: string;
    nativeApiPath: string;
    nativeAccept?: string;
    onProgress?: (loadedBytes: number, totalBytes: number | null) => void;
    signal?: AbortSignal;
  }): Promise<{ blob: Blob; contentType: string }> {
    let response: Response;

    if (isCapacitorNativeApp()) {
      const token = await this.getNativeToken();
      if (!token) throw new Error('GitHub token is missing in Android Keystore.');
      const first = await fetch(`${GITHUB_API_BASE}${params.nativeApiPath}`, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: params.nativeAccept || 'application/vnd.github+json',
          'X-GitHub-Api-Version': GITHUB_API_VERSION,
        },
        signal: params.signal,
      });

      if (first.status === 301 || first.status === 302 || first.status === 307 || first.status === 308) {
        const location = first.headers.get('location');
        if (!location || !location.startsWith('https://')) {
          throw new Error('Invalid download redirect URL from GitHub.');
        }
        // Fetch signed blob URL WITHOUT Authorization header
        response = await fetch(location, { method: 'GET', signal: params.signal });
      } else {
        response = first;
      }
    } else {
      response = await fetch(params.webEndpointUrl, {
        method: 'GET',
        credentials: 'include',
        signal: params.signal,
      });
    }

    if (!response.ok) {
      let msg = `Download failed (HTTP ${response.status})`;
      try {
        const err = (await response.json()) as { error?: string; message?: string };
        msg = err.error || err.message || msg;
      } catch {
        // ignore parse error
      }
      throw new Error(msg);
    }

    const contentType = response.headers.get('content-type') || 'application/octet-stream';
    const contentLengthHeader = response.headers.get('content-length');
    const totalBytes = contentLengthHeader ? Number(contentLengthHeader) : null;

    if (!response.body) {
      const blob = await response.blob();
      params.onProgress?.(blob.size, blob.size);
      return { blob, contentType };
    }

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        loaded += value.byteLength;
        params.onProgress?.(loaded, totalBytes && Number.isFinite(totalBytes) ? totalBytes : null);
      }
    }

    const blob = new Blob(chunks as BlobPart[], { type: contentType });
    return { blob, contentType };
  }
}

export const githubApiClient = new GitHubApiClient();
