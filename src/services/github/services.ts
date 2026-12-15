import JSZip from 'jszip';
import { isCapacitorNativeApp } from '@/src/providers/base';
import { githubApiClient, clearGitHubApiCache } from '@/src/services/github/client';
import {
  saveBlobToSafOrDownloads,
  type SavedFileResult,
  type SelectedSafFolder,
} from '@/src/services/androidStorageBridge';
import type {
  ActionsRunConclusion,
  ActionsRunStatus,
  GitHubActivityEntry,
  GitHubArtifact,
  GitHubAuthStatus,
  GitHubBranch,
  GitHubComment,
  GitHubCommitDetail,
  GitHubCommitSummary,
  GitHubDiagnosedIssue,
  GitHubDiffFile,
  GitHubFileContent,
  GitHubIssue,
  GitHubLogsBundle,
  GitHubPullRequest,
  GitHubRelease,
  GitHubRepo,
  GitHubTag,
  GitHubTreeEntry,
  GitHubUserProfile,
  GitHubWorkflow,
  GitHubWorkflowInputSpec,
  GitHubWorkflowJob,
  GitHubWorkflowRun,
} from '@/src/services/github/types';

function splitRepo(repoFullName: string): { owner: string; repo: string } {
  const parts = repoFullName.trim().split('/').filter(Boolean);
  if (parts.length !== 2) {
    throw new Error(`Invalid repository format "${repoFullName}". Expected "owner/repo".`);
  }
  return { owner: parts[0], repo: parts[1] };
}

function encodeContentPath(filePath: string): string {
  return filePath
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .map(encodeURIComponent)
    .join('/');
}

function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function decodeUtf8Base64(base64: string): string {
  const clean = base64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

export function computeUnifiedDiff(oldText: string, newText: string, filePath: string): string {
  const aLines = oldText.split(/\r?\n/);
  const bLines = newText.split(/\r?\n/);
  const out: string[] = [`--- a/${filePath}`, `+++ b/${filePath}`];
  const max = Math.max(aLines.length, bLines.length);
  let hunks = 0;
  for (let i = 0; i < max; i++) {
    const a = aLines[i];
    const b = bLines[i];
    if (a === b) continue;
    const ctxStart = Math.max(0, i - 1);
    out.push(`@@ -${ctxStart + 1} +${ctxStart + 1} @@`);
    if (ctxStart < i && aLines[ctxStart] !== undefined) out.push(` ${aLines[ctxStart]}`);
    if (a !== undefined) out.push(`-${a}`);
    if (b !== undefined) out.push(`+${b}`);
    hunks++;
    if (hunks >= 120) {
      out.push('... (additional changed lines omitted for preview)');
      break;
    }
  }
  if (hunks === 0) out.push(' (No line changes)');
  return out.join('\n');
}

export function parseWorkflowDispatchInputs(yamlText: string): {
  supportsDispatch: boolean;
  triggers: string[];
  inputs: GitHubWorkflowInputSpec[];
} {
  const triggers: string[] = [];
  const onMatch = yamlText.match(/^on:\s*([\s\S]*?)(?=^\S|\Z)/m);
  const onBlock = onMatch?.[1] || '';

  for (const trig of ['push', 'pull_request', 'workflow_dispatch', 'schedule', 'release', 'workflow_call']) {
    if (new RegExp(`\\b${trig}\\b`).test(onBlock) || new RegExp(`^on:\\s*\\[?[^\\n]*\\b${trig}\\b`, 'm').test(yamlText)) {
      triggers.push(trig);
    }
  }

  const supportsDispatch = triggers.includes('workflow_dispatch');
  const inputs: GitHubWorkflowInputSpec[] = [];

  if (supportsDispatch) {
    const inputsBlockMatch = yamlText.match(/workflow_dispatch:\s*\n(?:\s+inputs:\s*\n([\s\S]*?))(?=\n\S|\n[a-z_]+:|\Z)/);
    if (inputsBlockMatch?.[1]) {
      const lines = inputsBlockMatch[1].split(/\r?\n/);
      let current: GitHubWorkflowInputSpec | null = null;
      let inOptions = false;
      for (const line of lines) {
        if (!line.trim() || line.trim().startsWith('#')) continue;
        const indentMatch = line.match(/^(\s+)/);
        const indent = indentMatch ? indentMatch[1].length : 0;
        const trimmed = line.trim();

        if (indent <= 6 && /^[A-Za-z0-9_-]+:\s*$/.test(trimmed)) {
          if (current) inputs.push(current);
          current = {
            name: trimmed.replace(/:$/, ''),
            description: '',
            required: false,
            type: 'string',
          };
          inOptions = false;
          continue;
        }
        if (!current) continue;
        if (trimmed.startsWith('description:')) {
          current.description = trimmed.slice(12).trim().replace(/^['"]|['"]$/g, '');
          inOptions = false;
        } else if (trimmed.startsWith('required:')) {
          current.required = trimmed.slice(9).trim() === 'true';
          inOptions = false;
        } else if (trimmed.startsWith('default:')) {
          current.defaultValue = trimmed.slice(8).trim().replace(/^['"]|['"]$/g, '');
          inOptions = false;
        } else if (trimmed.startsWith('type:')) {
          const val = trimmed.slice(5).trim().replace(/^['"]|['"]$/g, '');
          if (val === 'boolean' || val === 'choice' || val === 'environment' || val === 'number') {
            current.type = val;
          } else {
            current.type = 'string';
          }
          inOptions = false;
        } else if (trimmed.startsWith('options:')) {
          current.options = [];
          inOptions = true;
        } else if (inOptions && trimmed.startsWith('-')) {
          current.options = current.options || [];
          current.options.push(trimmed.slice(1).trim().replace(/^['"]|['"]$/g, ''));
        }
      }
      if (current) inputs.push(current);
    }
  }

  return { supportsDispatch, triggers, inputs };
}

// 1. Auth Service
export const GitHubAuthService = {
  async getStatus(): Promise<GitHubAuthStatus> {
    if (isCapacitorNativeApp()) {
      const token = await githubApiClient.getNativeToken();
      if (!token) {
        return {
          connected: false,
          oauthConfigured: false,
          clientIdConfigured: false,
          callbackUrl: 'aethernet://auth/callback',
          scopes: [],
          rateLimit: null,
        };
      }
      const userRes = await githubApiClient.rest<Record<string, unknown>>({ path: '/user', skipCache: true });
      if (!userRes.ok) {
        if (userRes.status === 401) {
          await githubApiClient.clearNativeToken();
        }
        return {
          connected: false,
          revokedOrExpired: userRes.status === 401,
          error: userRes.error,
          oauthConfigured: false,
          clientIdConfigured: false,
          callbackUrl: 'aethernet://auth/callback',
          scopes: [],
          rateLimit: userRes.rateLimit,
        };
      }
      return {
        connected: true,
        authMethod: 'pat',
        oauthConfigured: false,
        clientIdConfigured: false,
        callbackUrl: 'aethernet://auth/callback',
        scopes: userRes.scopes,
        rateLimit: userRes.rateLimit,
        user: mapUserProfile(userRes.data),
      };
    }

    const res = await fetch('/api/github/auth/status', { credentials: 'include' });
    return (await res.json()) as GitHubAuthStatus;
  },

  async getOAuthUrl(scope?: string): Promise<{ configured: boolean; url?: string; callbackUrl?: string; error?: string }> {
    const qs = scope ? `?scope=${encodeURIComponent(scope)}` : '';
    const res = await fetch(`/api/github/auth/url${qs}`, { credentials: 'include' });
    return (await res.json()) as { configured: boolean; url?: string; callbackUrl?: string; error?: string };
  },

  async startDeviceFlow(clientId?: string): Promise<{
    device_code: string;
    user_code: string;
    verification_uri: string;
    expires_in: number;
    interval: number;
    error?: string;
  }> {
    const res = await fetch('/api/github/auth/device/start', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to start Device Flow');
    return data;
  },

  async pollDeviceFlow(deviceCode: string, clientId?: string): Promise<{
    connected: boolean;
    pending?: boolean;
    error?: string;
    errorDescription?: string;
    username?: string;
  }> {
    const res = await fetch('/api/github/auth/device/poll', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceCode, clientId }),
    });
    return res.json();
  },

  async connectWithToken(token: string): Promise<{ ok: boolean; status?: GitHubAuthStatus; error?: string }> {
    const clean = token.trim();
    if (!clean) return { ok: false, error: 'Token is empty.' };

    if (isCapacitorNativeApp()) {
      await githubApiClient.setNativeToken(clean);
      const st = await this.getStatus();
      if (!st.connected) {
        await githubApiClient.clearNativeToken();
        return { ok: false, error: st.error || 'Invalid GitHub token.' };
      }
      clearGitHubApiCache();
      return { ok: true, status: st };
    }

    const res = await fetch('/api/github/auth/pat', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: clean }),
    });
    const data = (await res.json()) as { ok: boolean; error?: string };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Authentication failed' };
    }
    clearGitHubApiCache();
    const status = await this.getStatus();
    return { ok: true, status };
  },

  async disconnect(): Promise<void> {
    clearGitHubApiCache();
    if (isCapacitorNativeApp()) {
      await githubApiClient.clearNativeToken();
      return;
    }
    await fetch('/api/github/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
  },
};

function mapUserProfile(d: Record<string, unknown>): GitHubUserProfile {
  return {
    login: String(d.login || ''),
    name: d.name ? String(d.name) : undefined,
    avatarUrl: d.avatar_url ? String(d.avatar_url) : undefined,
    htmlUrl: d.html_url ? String(d.html_url) : undefined,
    publicRepos: typeof d.public_repos === 'number' ? d.public_repos : undefined,
    privateRepos:
      typeof d.total_private_repos === 'number'
        ? d.total_private_repos
        : typeof d.owned_private_repos === 'number'
          ? d.owned_private_repos
          : undefined,
    plan: (d.plan as { name?: string } | undefined)?.name,
  };
}

// 2. Account Service
export const GitHubAccountService = {
  async getCurrentUser(): Promise<GitHubUserProfile | null> {
    const res = await githubApiClient.rest<Record<string, unknown>>({ path: '/user' });
    if (!res.ok || !res.data) return null;
    return mapUserProfile(res.data);
  },

  async listOrganizations(): Promise<Array<{ login: string; avatarUrl?: string; description?: string }>> {
    const res = await githubApiClient.rest<Array<Record<string, unknown>>>({ path: '/user/orgs?per_page=50' });
    if (!res.ok || !Array.isArray(res.data)) return [];
    return res.data.map((o) => ({
      login: String(o.login || ''),
      avatarUrl: o.avatar_url ? String(o.avatar_url) : undefined,
      description: o.description ? String(o.description) : undefined,
    }));
  },
};

function mapRepo(r: Record<string, unknown>): GitHubRepo {
  const ownerObj = r.owner as { login?: string; type?: 'User' | 'Organization' } | undefined;
  return {
    id: Number(r.id || 0),
    name: String(r.name || ''),
    fullName: String(r.full_name || ''),
    owner: ownerObj?.login || String(r.full_name || '').split('/')[0] || '',
    ownerType: ownerObj?.type,
    description: String(r.description || ''),
    private: Boolean(r.private),
    archived: Boolean(r.archived),
    fork: Boolean(r.fork),
    htmlUrl: String(r.html_url || ''),
    defaultBranch: String(r.default_branch || 'main'),
    language: r.language ? String(r.language) : null,
    updatedAt: String(r.updated_at || ''),
    pushedAt: String(r.pushed_at || ''),
    stargazersCount: Number(r.stargazers_count || 0),
    openIssuesCount: Number(r.open_issues_count || 0),
    permissions: r.permissions as GitHubRepo['permissions'],
  };
}

// 3. Repository Service
export const GitHubRepositoryService = {
  async listRepositories(params?: {
    page?: number;
    perPage?: number;
    visibility?: 'all' | 'public' | 'private';
    affiliation?: string;
    sort?: 'updated' | 'pushed' | 'full_name' | 'created';
  }): Promise<{ repos: GitHubRepo[]; nextPage: number | null; error?: string }> {
    const qs = new URLSearchParams();
    qs.set('per_page', String(params?.perPage ?? 50));
    qs.set('page', String(params?.page ?? 1));
    qs.set('sort', params?.sort ?? 'updated');
    qs.set('visibility', params?.visibility ?? 'all');
    qs.set('affiliation', params?.affiliation ?? 'owner,collaborator,organization_member');

    const res = await githubApiClient.rest<Array<Record<string, unknown>>>({
      path: `/user/repos?${qs.toString()}`,
    });
    if (!res.ok || !Array.isArray(res.data)) {
      return { repos: [], nextPage: null, error: res.error };
    }
    return {
      repos: res.data.map(mapRepo),
      nextPage: res.nextPage,
    };
  },

  async getRepository(repoFullName: string): Promise<{ repo: GitHubRepo | null; error?: string }> {
    const { owner, repo } = splitRepo(repoFullName);
    const res = await githubApiClient.rest<Record<string, unknown>>({ path: `/repos/${owner}/${repo}` });
    if (!res.ok || !res.data) return { repo: null, error: res.error };
    return { repo: mapRepo(res.data) };
  },

  async createRepository(params: {
    name: string;
    description?: string;
    isPrivate?: boolean;
    autoInit?: boolean;
    org?: string;
  }): Promise<{ ok: boolean; repo?: GitHubRepo; error?: string }> {
    const path = params.org ? `/orgs/${encodeURIComponent(params.org)}/repos` : '/user/repos';
    const res = await githubApiClient.rest<Record<string, unknown>>({
      method: 'POST',
      path,
      body: {
        name: params.name.trim(),
        description: params.description?.trim() || '',
        private: Boolean(params.isPrivate),
        auto_init: params.autoInit !== false,
      },
    });
    if (!res.ok || !res.data) return { ok: false, error: res.error };
    return { ok: true, repo: mapRepo(res.data) };
  },

  async updateRepositorySettings(
    repoFullName: string,
    patch: {
      name?: string;
      description?: string;
      private?: boolean;
      archived?: boolean;
      default_branch?: string;
    }
  ): Promise<{ ok: boolean; repo?: GitHubRepo; error?: string }> {
    const { owner, repo } = splitRepo(repoFullName);
    const res = await githubApiClient.rest<Record<string, unknown>>({
      method: 'PATCH',
      path: `/repos/${owner}/${repo}`,
      body: patch,
    });
    if (!res.ok || !res.data) return { ok: false, error: res.error };
    return { ok: true, repo: mapRepo(res.data) };
  },

  async deleteRepository(repoFullName: string): Promise<{ ok: boolean; error?: string }> {
    const { owner, repo } = splitRepo(repoFullName);
    const res = await githubApiClient.rest({
      method: 'DELETE',
      path: `/repos/${owner}/${repo}`,
    });
    return { ok: res.ok, error: res.error };
  },

  async listCollaborators(repoFullName: string): Promise<Array<{ login: string; avatarUrl?: string; roleName?: string }>> {
    const { owner, repo } = splitRepo(repoFullName);
    const res = await githubApiClient.rest<Array<Record<string, unknown>>>({
      path: `/repos/${owner}/${repo}/collaborators?per_page=50`,
    });
    if (!res.ok || !Array.isArray(res.data)) return [];
    return res.data.map((c) => ({
      login: String(c.login || ''),
      avatarUrl: c.avatar_url ? String(c.avatar_url) : undefined,
      roleName: c.role_name ? String(c.role_name) : undefined,
    }));
  },
};

// 4. Contents Service
export const GitHubContentsService = {
  async getTree(repoFullName: string, ref = 'main'): Promise<GitHubTreeEntry[]> {
    const { owner, repo } = splitRepo(repoFullName);
    const res = await githubApiClient.rest<{ tree?: Array<Record<string, unknown>> }>({
      path: `/repos/${owner}/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`,
    });
    if (!res.ok || !Array.isArray(res.data?.tree)) return [];
    return res.data.tree.map((node) => {
      const p = String(node.path || '');
      return {
        path: p,
        name: p.split('/').pop() || p,
        type: node.type === 'tree' ? 'dir' : 'file',
        sha: String(node.sha || ''),
        size: typeof node.size === 'number' ? node.size : undefined,
      };
    });
  },

  async readFile(repoFullName: string, filePath: string, ref?: string): Promise<{ ok: boolean; file?: GitHubFileContent; error?: string }> {
    const { owner, repo } = splitRepo(repoFullName);
    const encoded = encodeContentPath(filePath);
    const qs = ref ? `?ref=${encodeURIComponent(ref)}` : '';
    const res = await githubApiClient.rest<Record<string, unknown>>({
      path: `/repos/${owner}/${repo}/contents/${encoded}${qs}`,
      skipCache: true,
    });
    if (!res.ok || !res.data) return { ok: false, error: res.error };

    // Handle files > 1MB via Git Blob API if content is empty
    const size = Number(res.data.size || 0);
    const sha = String(res.data.sha || '');
    let base64Str = typeof res.data.content === 'string' ? res.data.content : '';
    if (!base64Str && sha && size <= 10 * 1024 * 1024) {
      const blobRes = await githubApiClient.rest<{ content?: string; encoding?: string }>({
        path: `/repos/${owner}/${repo}/git/blobs/${sha}`,
      });
      if (blobRes.ok && blobRes.data?.content) {
        base64Str = blobRes.data.content;
      }
    }

    const decoded = base64Str ? decodeUtf8Base64(base64Str) : '';
    const isBinary = decoded.includes('\u0000');

    return {
      ok: true,
      file: {
        path: String(res.data.path || filePath),
        name: String(res.data.name || filePath.split('/').pop() || filePath),
        sha,
        size,
        encoding: String(res.data.encoding || 'base64'),
        content: isBinary ? `[Binary file (${size} bytes)]` : decoded,
        htmlUrl: res.data.html_url ? String(res.data.html_url) : undefined,
        isBinary,
      },
    };
  },

  async commitFile(params: {
    repoFullName: string;
    path: string;
    content: string;
    message: string;
    branch: string;
    expectedSha?: string;
    isBase64Already?: boolean;
  }): Promise<{ ok: boolean; commitSha?: string; fileSha?: string; conflict?: boolean; error?: string }> {
    const { owner, repo } = splitRepo(params.repoFullName);
    const encoded = encodeContentPath(params.path);

    // Collaborative conflict check: inspect live SHA before overwriting
    const liveRes = await githubApiClient.rest<{ sha?: string }>({
      path: `/repos/${owner}/${repo}/contents/${encoded}?ref=${encodeURIComponent(params.branch)}`,
      skipCache: true,
    });
    const liveSha = liveRes.ok ? liveRes.data?.sha : undefined;
    if (params.expectedSha && liveSha && params.expectedSha !== liveSha) {
      return {
        ok: false,
        conflict: true,
        error: `Conflict detected: "${params.path}" was modified remotely by another commit (${liveSha.slice(0, 7)} != expected ${params.expectedSha.slice(0, 7)}). Refresh the file before committing.`,
      };
    }

    const payloadBase64 = params.isBase64Already ? params.content : encodeUtf8Base64(params.content);
    const putRes = await githubApiClient.rest<{
      commit?: { sha?: string };
      content?: { sha?: string };
    }>({
      method: 'PUT',
      path: `/repos/${owner}/${repo}/contents/${encoded}`,
      body: {
        message: params.message,
        content: payloadBase64,
        branch: params.branch,
        ...(liveSha ? { sha: liveSha } : {}),
      },
    });

    if (!putRes.ok) {
      return {
        ok: false,
        conflict: putRes.status === 409 || putRes.status === 422,
        error: putRes.error || `Commit failed (${putRes.status})`,
      };
    }

    return {
      ok: true,
      commitSha: putRes.data?.commit?.sha,
      fileSha: putRes.data?.content?.sha,
    };
  },

  async deleteFile(params: {
    repoFullName: string;
    path: string;
    message: string;
    branch: string;
    sha?: string;
  }): Promise<{ ok: boolean; commitSha?: string; error?: string }> {
    const { owner, repo } = splitRepo(params.repoFullName);
    const encoded = encodeContentPath(params.path);
    let sha = params.sha;
    if (!sha) {
      const check = await githubApiClient.rest<{ sha?: string }>({
        path: `/repos/${owner}/${repo}/contents/${encoded}?ref=${encodeURIComponent(params.branch)}`,
        skipCache: true,
      });
      sha = check.data?.sha;
    }
    if (!sha) return { ok: false, error: 'Cannot determine file SHA for deletion.' };

    const res = await githubApiClient.rest<{ commit?: { sha?: string } }>({
      method: 'DELETE',
      path: `/repos/${owner}/${repo}/contents/${encoded}`,
      body: {
        message: params.message,
        sha,
        branch: params.branch,
      },
    });
    return {
      ok: res.ok,
      commitSha: res.data?.commit?.sha,
      error: res.error,
    };
  },

  async renameOrMoveFile(params: {
    repoFullName: string;
    oldPath: string;
    newPath: string;
    branch: string;
    message: string;
  }): Promise<{ ok: boolean; error?: string }> {
    const read = await this.readFile(params.repoFullName, params.oldPath, params.branch);
    if (!read.ok || !read.file) return { ok: false, error: read.error || 'Source file not found.' };
    if (read.file.isBinary) return { ok: false, error: 'Binary file move via Contents API requires downloading and re-uploading.' };

    const createRes = await this.commitFile({
      repoFullName: params.repoFullName,
      path: params.newPath,
      content: read.file.content,
      message: params.message,
      branch: params.branch,
    });
    if (!createRes.ok) return { ok: false, error: createRes.error };

    const delRes = await this.deleteFile({
      repoFullName: params.repoFullName,
      path: params.oldPath,
      message: `${params.message} (remove old path)`,
      branch: params.branch,
      sha: read.file.sha,
    });
    return { ok: delRes.ok, error: delRes.error };
  },

  async searchCode(repoFullName: string, query: string): Promise<Array<{ path: string; name: string; sha: string }>> {
    const q = encodeURIComponent(`${query.trim()} repo:${repoFullName}`);
    const res = await githubApiClient.rest<{ items?: Array<Record<string, unknown>> }>({
      path: `/search/code?q=${q}&per_page=30`,
    });
    if (!res.ok || !Array.isArray(res.data?.items)) return [];
    return res.data.items.map((item) => ({
      path: String(item.path || ''),
      name: String(item.name || ''),
      sha: String(item.sha || ''),
    }));
  },
};

// 5. Branch Service
export const GitHubBranchService = {
  async listBranches(repoFullName: string): Promise<GitHubBranch[]> {
    const { owner, repo } = splitRepo(repoFullName);
    const res = await githubApiClient.rest<Array<Record<string, unknown>>>({
      path: `/repos/${owner}/${repo}/branches?per_page=100`,
    });
    if (!res.ok || !Array.isArray(res.data)) return [];
    return res.data.map((b) => ({
      name: String(b.name || ''),
      protected: Boolean(b.protected),
      commitSha: String((b.commit as { sha?: string } | undefined)?.sha || ''),
    }));
  },

  async createBranch(params: {
    repoFullName: string;
    newBranchName: string;
    sourceSha: string;
  }): Promise<{ ok: boolean; error?: string }> {
    const { owner, repo } = splitRepo(params.repoFullName);
    const res = await githubApiClient.rest({
      method: 'POST',
      path: `/repos/${owner}/${repo}/git/refs`,
      body: {
        ref: `refs/heads/${params.newBranchName.trim()}`,
        sha: params.sourceSha,
      },
    });
    return { ok: res.ok, error: res.error };
  },

  async deleteBranch(repoFullName: string, branchName: string): Promise<{ ok: boolean; error?: string }> {
    const { owner, repo } = splitRepo(repoFullName);
    const res = await githubApiClient.rest({
      method: 'DELETE',
      path: `/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(branchName)}`,
    });
    return { ok: res.ok, error: res.error };
  },
};

// 6. Commit & Tag Service
export const GitHubCommitService = {
  async listCommits(params: {
    repoFullName: string;
    sha?: string;
    path?: string;
    page?: number;
    perPage?: number;
  }): Promise<GitHubCommitSummary[]> {
    const { owner, repo } = splitRepo(params.repoFullName);
    const qs = new URLSearchParams();
    qs.set('per_page', String(params.perPage ?? 30));
    qs.set('page', String(params.page ?? 1));
    if (params.sha) qs.set('sha', params.sha);
    if (params.path) qs.set('path', params.path);

    const res = await githubApiClient.rest<Array<Record<string, unknown>>>({
      path: `/repos/${owner}/${repo}/commits?${qs.toString()}`,
    });
    if (!res.ok || !Array.isArray(res.data)) return [];
    return res.data.map(mapCommitSummary);
  },

  async getCommit(repoFullName: string, sha: string): Promise<GitHubCommitDetail | null> {
    const { owner, repo } = splitRepo(repoFullName);
    const res = await githubApiClient.rest<Record<string, unknown>>({
      path: `/repos/${owner}/${repo}/commits/${encodeURIComponent(sha)}`,
    });
    if (!res.ok || !res.data) return null;
    const base = mapCommitSummary(res.data);
    const filesRaw = Array.isArray(res.data.files) ? (res.data.files as Array<Record<string, unknown>>) : [];
    return {
      ...base,
      stats: res.data.stats as GitHubCommitDetail['stats'],
      files: filesRaw.map(mapDiffFile),
    };
  },

  async listTags(repoFullName: string): Promise<GitHubTag[]> {
    const { owner, repo } = splitRepo(repoFullName);
    const res = await githubApiClient.rest<Array<Record<string, unknown>>>({
      path: `/repos/${owner}/${repo}/tags?per_page=50`,
    });
    if (!res.ok || !Array.isArray(res.data)) return [];
    return res.data.map((t) => ({
      name: String(t.name || ''),
      commitSha: String((t.commit as { sha?: string } | undefined)?.sha || ''),
    }));
  },

  async createTag(params: {
    repoFullName: string;
    tagName: string;
    targetSha: string;
  }): Promise<{ ok: boolean; error?: string }> {
    const { owner, repo } = splitRepo(params.repoFullName);
    const res = await githubApiClient.rest({
      method: 'POST',
      path: `/repos/${owner}/${repo}/git/refs`,
      body: {
        ref: `refs/tags/${params.tagName.trim()}`,
        sha: params.targetSha,
      },
    });
    return { ok: res.ok, error: res.error };
  },
};

function mapCommitSummary(c: Record<string, unknown>): GitHubCommitSummary {
  const commitObj = c.commit as { message?: string; author?: { name?: string; date?: string } } | undefined;
  const authorObj = c.author as { login?: string; avatar_url?: string } | undefined;
  const sha = String(c.sha || '');
  return {
    sha,
    shortSha: sha.slice(0, 7),
    message: String(commitObj?.message || ''),
    authorName: String(commitObj?.author?.name || authorObj?.login || 'Unknown'),
    authorLogin: authorObj?.login,
    authorAvatar: authorObj?.avatar_url,
    date: String(commitObj?.author?.date || ''),
    htmlUrl: String(c.html_url || ''),
  };
}

function mapDiffFile(f: Record<string, unknown>): GitHubDiffFile {
  return {
    filename: String(f.filename || ''),
    status: String(f.status || 'modified'),
    additions: Number(f.additions || 0),
    deletions: Number(f.deletions || 0),
    changes: Number(f.changes || 0),
    patch: typeof f.patch === 'string' ? f.patch : undefined,
    previousFilename: f.previous_filename ? String(f.previous_filename) : undefined,
  };
}

// 7. Diff & Comparison Service
export const GitHubDiffService = {
  async compareRefs(repoFullName: string, base: string, head: string): Promise<{
    ok: boolean;
    status?: string;
    aheadBy?: number;
    behindBy?: number;
    totalCommits?: number;
    commits: GitHubCommitSummary[];
    files: GitHubDiffFile[];
    error?: string;
  }> {
    const { owner, repo } = splitRepo(repoFullName);
    const res = await githubApiClient.rest<Record<string, unknown>>({
      path: `/repos/${owner}/${repo}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`,
    });
    if (!res.ok || !res.data) {
      return { ok: false, commits: [], files: [], error: res.error };
    }
    const commitsRaw = Array.isArray(res.data.commits) ? (res.data.commits as Array<Record<string, unknown>>) : [];
    const filesRaw = Array.isArray(res.data.files) ? (res.data.files as Array<Record<string, unknown>>) : [];
    return {
      ok: true,
      status: String(res.data.status || ''),
      aheadBy: Number(res.data.ahead_by || 0),
      behindBy: Number(res.data.behind_by || 0),
      totalCommits: Number(res.data.total_commits || 0),
      commits: commitsRaw.map(mapCommitSummary),
      files: filesRaw.map(mapDiffFile),
    };
  },
};

// 8. Workflow Service
export const GitHubWorkflowService = {
  async listWorkflows(repoFullName: string): Promise<GitHubWorkflow[]> {
    const { owner, repo } = splitRepo(repoFullName);
    const res = await githubApiClient.rest<{ workflows?: Array<Record<string, unknown>> }>({
      path: `/repos/${owner}/${repo}/actions/workflows?per_page=100`,
    });
    if (!res.ok || !Array.isArray(res.data?.workflows)) return [];
    return res.data.workflows.map((w) => ({
      id: Number(w.id || 0),
      name: String(w.name || ''),
      path: String(w.path || ''),
      state: String(w.state || 'active'),
      htmlUrl: String(w.html_url || ''),
      createdAt: String(w.created_at || ''),
      updatedAt: String(w.updated_at || ''),
    }));
  },

  async setWorkflowEnabled(repoFullName: string, workflowId: number, enable: boolean): Promise<{ ok: boolean; error?: string }> {
    const { owner, repo } = splitRepo(repoFullName);
    const action = enable ? 'enable' : 'disable';
    const res = await githubApiClient.rest({
      method: 'PUT',
      path: `/repos/${owner}/${repo}/actions/workflows/${workflowId}/${action}`,
    });
    return { ok: res.ok, error: res.error };
  },

  async triggerWorkflowDispatch(params: {
    repoFullName: string;
    workflowId: number | string;
    ref: string;
    inputs?: Record<string, string>;
  }): Promise<{ ok: boolean; error?: string }> {
    const { owner, repo } = splitRepo(params.repoFullName);
    const res = await githubApiClient.rest({
      method: 'POST',
      path: `/repos/${owner}/${repo}/actions/workflows/${encodeURIComponent(String(params.workflowId))}/dispatches`,
      body: {
        ref: params.ref,
        inputs: params.inputs ?? {},
      },
    });
    return { ok: res.ok, error: res.error };
  },
};

// 9. Workflow Run Service
export const GitHubWorkflowRunService = {
  async listRuns(params: {
    repoFullName: string;
    workflowId?: number;
    branch?: string;
    status?: string;
    event?: string;
    created?: string;
    page?: number;
    perPage?: number;
  }): Promise<GitHubWorkflowRun[]> {
    const { owner, repo } = splitRepo(params.repoFullName);
    const qs = new URLSearchParams();
    qs.set('per_page', String(params.perPage ?? 30));
    qs.set('page', String(params.page ?? 1));
    if (params.branch) qs.set('branch', params.branch);
    if (params.status) qs.set('status', params.status);
    if (params.event) qs.set('event', params.event);
    if (params.created) qs.set('created', params.created);

    const basePath = params.workflowId
      ? `/repos/${owner}/${repo}/actions/workflows/${params.workflowId}/runs`
      : `/repos/${owner}/${repo}/actions/runs`;

    const res = await githubApiClient.rest<{ workflow_runs?: Array<Record<string, unknown>> }>({
      path: `${basePath}?${qs.toString()}`,
      skipCache: true,
    });
    if (!res.ok || !Array.isArray(res.data?.workflow_runs)) return [];
    return res.data.workflow_runs.map(mapWorkflowRun);
  },

  async getRun(repoFullName: string, runId: number): Promise<GitHubWorkflowRun | null> {
    const { owner, repo } = splitRepo(repoFullName);
    const res = await githubApiClient.rest<Record<string, unknown>>({
      path: `/repos/${owner}/${repo}/actions/runs/${runId}`,
      skipCache: true,
    });
    if (!res.ok || !res.data) return null;
    return mapWorkflowRun(res.data);
  },

  async cancelRun(repoFullName: string, runId: number): Promise<{ ok: boolean; error?: string }> {
    const { owner, repo } = splitRepo(repoFullName);
    const res = await githubApiClient.rest({
      method: 'POST',
      path: `/repos/${owner}/${repo}/actions/runs/${runId}/cancel`,
    });
    return { ok: res.ok, error: res.error };
  },

  async rerunRun(repoFullName: string, runId: number, failedOnly = false): Promise<{ ok: boolean; error?: string }> {
    const { owner, repo } = splitRepo(repoFullName);
    const suffix = failedOnly ? 'rerun-failed-jobs' : 'rerun';
    const res = await githubApiClient.rest({
      method: 'POST',
      path: `/repos/${owner}/${repo}/actions/runs/${runId}/${suffix}`,
    });
    return { ok: res.ok, error: res.error };
  },
};

function mapWorkflowRun(r: Record<string, unknown>): GitHubWorkflowRun {
  const actor = r.actor as { login?: string; avatar_url?: string } | undefined;
  return {
    id: Number(r.id || 0),
    name: String(r.name || ''),
    runNumber: Number(r.run_number || 0),
    workflowId: Number(r.workflow_id || 0),
    status: (String(r.status || 'unknown') as ActionsRunStatus),
    conclusion: (r.conclusion ? String(r.conclusion) : null) as ActionsRunConclusion,
    headBranch: String(r.head_branch || ''),
    headSha: String(r.head_sha || ''),
    event: String(r.event || ''),
    actorLogin: actor?.login || '',
    actorAvatar: actor?.avatar_url,
    createdAt: String(r.created_at || ''),
    updatedAt: String(r.updated_at || ''),
    runStartedAt: r.run_started_at ? String(r.run_started_at) : undefined,
    htmlUrl: String(r.html_url || ''),
  };
}

// 10. Job Service
export const GitHubJobService = {
  async listRunJobs(repoFullName: string, runId: number): Promise<GitHubWorkflowJob[]> {
    const { owner, repo } = splitRepo(repoFullName);
    const res = await githubApiClient.rest<{ jobs?: Array<Record<string, unknown>> }>({
      path: `/repos/${owner}/${repo}/actions/runs/${runId}/jobs?per_page=100`,
      skipCache: true,
    });
    if (!res.ok || !Array.isArray(res.data?.jobs)) return [];
    return res.data.jobs.map((j) => ({
      id: Number(j.id || 0),
      runId: Number(j.run_id || runId),
      name: String(j.name || ''),
      status: String(j.status || 'unknown') as ActionsRunStatus,
      conclusion: (j.conclusion ? String(j.conclusion) : null) as ActionsRunConclusion,
      startedAt: j.started_at ? String(j.started_at) : undefined,
      completedAt: j.completed_at ? String(j.completed_at) : undefined,
      runnerName: j.runner_name ? String(j.runner_name) : undefined,
      steps: (Array.isArray(j.steps) ? j.steps : []).map((s: Record<string, unknown>) => ({
        number: Number(s.number || 0),
        name: String(s.name || ''),
        status: String(s.status || 'unknown') as ActionsRunStatus,
        conclusion: (s.conclusion ? String(s.conclusion) : null) as ActionsRunConclusion,
        startedAt: s.started_at ? String(s.started_at) : undefined,
        completedAt: s.completed_at ? String(s.completed_at) : undefined,
      })),
    }));
  },
};

// 11. Logs & Diagnosis Services
export const GitHubLogsService = {
  async fetchRunOrJobLogs(params: {
    repoFullName: string;
    runId?: number;
    jobId?: number;
  }): Promise<GitHubLogsBundle> {
    const { owner, repo } = splitRepo(params.repoFullName);

    if (!isCapacitorNativeApp()) {
      const qs = new URLSearchParams({ owner, repo });
      if (params.jobId) qs.set('jobId', String(params.jobId));
      else if (params.runId) qs.set('runId', String(params.runId));

      const res = await fetch(`/api/github/logs?${qs.toString()}`, { credentials: 'include' });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Failed to retrieve logs.');
      }
      return json as GitHubLogsBundle;
    }

    // Native Android APK direct redirect-safe log download + JSZip unpacking
    if (params.jobId) {
      const { blob } = await githubApiClient.downloadBinaryWithProgress({
        webEndpointUrl: '',
        nativeApiPath: `/repos/${owner}/${repo}/actions/jobs/${params.jobId}/logs`,
      });
      const rawText = await blob.text();
      return {
        kind: 'job',
        jobId: params.jobId,
        rawText: rawText.slice(0, 350_000),
        truncated: rawText.length > 350_000,
        files: [{ path: `job-${params.jobId}.log`, content: rawText.slice(0, 350_000) }],
        diagnosis: GitHubDiagnosisService.analyzeTextLocally(rawText),
      };
    }

    if (!params.runId) throw new Error('runId or jobId required');
    const { blob } = await githubApiClient.downloadBinaryWithProgress({
      webEndpointUrl: '',
      nativeApiPath: `/repos/${owner}/${repo}/actions/runs/${params.runId}/logs`,
    });
    const zip = await JSZip.loadAsync(blob);
    const files: Array<{ path: string; sizeBytes?: number; content: string }> = [];
    for (const [entryPath, entry] of Object.entries(zip.files)) {
      if (entry.dir) continue;
      const content = (await entry.async('string')).slice(0, 120_000);
      files.push({ path: entryPath, sizeBytes: content.length, content });
      if (files.length >= 40) break;
    }
    const rawText = files.map((f) => `=== ${f.path} ===\n${f.content}`).join('\n\n');
    return {
      kind: 'run',
      runId: params.runId,
      rawText: rawText.slice(0, 350_000),
      truncated: rawText.length > 350_000,
      files,
      diagnosis: GitHubDiagnosisService.analyzeTextLocally(rawText),
    };
  },
};

export const GitHubDiagnosisService = {
  analyzeTextLocally(logText: string): {
    issues: GitHubDiagnosedIssue[];
    errorLinesCount: number;
    warningLinesCount: number;
  } {
    const lines = logText.split(/\r?\n/);
    let errorLinesCount = 0;
    let warningLinesCount = 0;
    for (const l of lines) {
      if (/\b(error|failed|exception|fatal|not ok)\b/i.test(l)) errorLinesCount++;
      else if (/\bwarn(ing)?\b/i.test(l)) warningLinesCount++;
    }
    const issues: GitHubDiagnosedIssue[] = [];
    const rules: Array<{
      cat: string;
      re: RegExp;
      title: string;
      solution: string;
      risk: 'low' | 'medium' | 'high';
    }> = [
      {
        cat: 'vite',
        re: /Failed to resolve import ["']([^"']+)["']|Rolldown failed to resolve import ["']([^"']+)["']/i,
        title: 'Module / Import Resolution Failure',
        solution: 'Verify package.json dependencies and import paths.',
        risk: 'low',
      },
      {
        cat: 'typescript',
        re: /([^\s:]+\.tsx?)\((\d+),(\d+)\):\s*error\s+(TS\d+):\s*(.+)/i,
        title: 'TypeScript Compilation Error',
        solution: 'Fix the reported TypeScript type or symbol error.',
        risk: 'low',
      },
      {
        cat: 'gradle',
        re: /Execution failed for task ['"]([^'"]+)['"]|Could not resolve\s+([^\s]+)/i,
        title: 'Android Gradle Build Error',
        solution: 'Check Gradle dependencies, Java version (17), and build.gradle configuration.',
        risk: 'medium',
      },
      {
        cat: 'kotlin',
        re: /e:\s+file:\/\/\/([^\s:]+):(\d+):(\d+)\s+(.+)/i,
        title: 'Kotlin Compiler Error',
        solution: 'Fix syntax or type mismatch in the Kotlin file.',
        risk: 'medium',
      },
    ];

    for (const rule of rules) {
      for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(rule.re);
        if (!m) continue;
        issues.push({
          id: `local-${issues.length + 1}`,
          category: rule.cat,
          title: rule.title,
          location: `Log line ${i + 1}`,
          logExcerpt: lines.slice(Math.max(0, i - 2), Math.min(lines.length, i + 6)).join('\n'),
          rootCause: lines[i].trim(),
          confidence: 'high',
          suggestedSolution: rule.solution,
          filesAffected: [],
          riskAssessment: rule.risk,
        });
        break;
      }
    }
    return { issues, errorLinesCount, warningLinesCount };
  },

  async diagnoseOnServer(logText: string): Promise<{
    issues: GitHubDiagnosedIssue[];
    errorLinesCount: number;
    warningLinesCount: number;
  }> {
    if (isCapacitorNativeApp()) {
      return this.analyzeTextLocally(logText);
    }
    const res = await fetch('/api/github/diagnose-logs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ logText }),
    });
    if (!res.ok) return this.analyzeTextLocally(logText);
    return res.json();
  },
};

// 12. Artifact & Download Services
export const GitHubArtifactService = {
  async listRunArtifacts(repoFullName: string, runId: number): Promise<GitHubArtifact[]> {
    const { owner, repo } = splitRepo(repoFullName);
    const res = await githubApiClient.rest<{ artifacts?: Array<Record<string, unknown>> }>({
      path: `/repos/${owner}/${repo}/actions/runs/${runId}/artifacts?per_page=100`,
      skipCache: true,
    });
    if (!res.ok || !Array.isArray(res.data?.artifacts)) return [];
    return res.data.artifacts.map((a) => mapArtifact(a, runId));
  },

  async findLatestSuccessfulBuild(params: {
    repoFullName: string;
    workflowId?: number;
  }): Promise<{
    run: GitHubWorkflowRun | null;
    artifacts: GitHubArtifact[];
  }> {
    const runs = await GitHubWorkflowRunService.listRuns({
      repoFullName: params.repoFullName,
      workflowId: params.workflowId,
      status: 'success',
      perPage: 15,
    });
    if (runs.length === 0) return { run: null, artifacts: [] };

    // Return the latest successful run that actually has non-expired artifacts (or the latest run if none)
    for (const run of runs) {
      const arts = await this.listRunArtifacts(params.repoFullName, run.id);
      const valid = arts.filter((a) => !a.expired);
      if (valid.length > 0) {
        return { run, artifacts: arts };
      }
    }
    const fallbackArts = await this.listRunArtifacts(params.repoFullName, runs[0].id);
    return { run: runs[0], artifacts: fallbackArts };
  },
};

function mapArtifact(a: Record<string, unknown>, runId?: number): GitHubArtifact {
  const wfRun = a.workflow_run as { id?: number; head_branch?: string } | undefined;
  return {
    id: Number(a.id || 0),
    name: String(a.name || ''),
    sizeInBytes: Number(a.size_in_bytes || 0),
    archiveDownloadUrl: String(a.archive_download_url || ''),
    expired: Boolean(a.expired),
    createdAt: String(a.created_at || ''),
    updatedAt: String(a.updated_at || ''),
    expiresAt: String(a.expires_at || ''),
    workflowRunId: wfRun?.id ?? runId,
    workflowRunBranch: wfRun?.head_branch,
  };
}

export const GitHubDownloadService = {
  async downloadAndSaveArtifact(params: {
    repoFullName: string;
    artifact: GitHubArtifact;
    extractInnerApkOrFiles?: boolean;
    folder?: SelectedSafFolder | null;
    onProgress?: (loadedBytes: number, totalBytes: number | null) => void;
    signal?: AbortSignal;
  }): Promise<{
    zipBlob: Blob;
    savedFiles: SavedFileResult[];
    archiveEntries: Array<{ path: string; sizeBytes: number }>;
  }> {
    if (params.artifact.expired) {
      throw new Error(`Artifact "${params.artifact.name}" has expired on GitHub and is no longer downloadable.`);
    }

    const { owner, repo } = splitRepo(params.repoFullName);
    const zipFilename = params.artifact.name.toLowerCase().endsWith('.zip')
      ? params.artifact.name
      : `${params.artifact.name}.zip`;

    const webEndpointUrl = `/api/github/artifacts/download?owner=${encodeURIComponent(
      owner
    )}&repo=${encodeURIComponent(repo)}&artifactId=${params.artifact.id}&name=${encodeURIComponent(zipFilename)}`;
    const nativeApiPath = `/repos/${owner}/${repo}/actions/artifacts/${params.artifact.id}/zip`;

    const { blob } = await githubApiClient.downloadBinaryWithProgress({
      webEndpointUrl,
      nativeApiPath,
      onProgress: params.onProgress,
      signal: params.signal,
    });

    if (blob.size === 0) {
      throw new Error('Downloaded artifact file is empty (0 bytes).');
    }

    // Verify ZIP structure and inspect inner files (e.g. app-debug.apk)
    const zip = await JSZip.loadAsync(blob);
    const archiveEntries: Array<{ path: string; sizeBytes: number }> = [];
    const innerBuildsToSave: Array<{ name: string; blob: Blob }> = [];

    for (const [entryPath, entry] of Object.entries(zip.files)) {
      if (entry.dir) continue;
      const u8 = await entry.async('uint8array');
      archiveEntries.push({ path: entryPath, sizeBytes: u8.byteLength });

      if (params.extractInnerApkOrFiles && /\.(apk|aab|jar|txt|log|json)$/i.test(entryPath)) {
        const cleanName = entryPath.split('/').pop() || entryPath;
        const mime = cleanName.endsWith('.apk')
          ? 'application/vnd.android.package-archive'
          : 'application/octet-stream';
        innerBuildsToSave.push({
          name: cleanName,
          blob: new Blob([u8 as BlobPart], { type: mime }),
        });
      }
    }

    const savedFiles: SavedFileResult[] = [];
    if (innerBuildsToSave.length > 0) {
      for (const item of innerBuildsToSave) {
        const saved = await saveBlobToSafOrDownloads({
          blob: item.blob,
          filename: item.name,
          folder: params.folder,
        });
        savedFiles.push(saved);
      }
    } else {
      const saved = await saveBlobToSafOrDownloads({
        blob,
        filename: zipFilename,
        folder: params.folder,
      });
      savedFiles.push(saved);
    }

    return { zipBlob: blob, savedFiles, archiveEntries };
  },

  async downloadAndSaveReleaseAsset(params: {
    repoFullName: string;
    assetId: number;
    assetName: string;
    folder?: SelectedSafFolder | null;
    onProgress?: (loadedBytes: number, totalBytes: number | null) => void;
    signal?: AbortSignal;
  }): Promise<SavedFileResult> {
    const { owner, repo } = splitRepo(params.repoFullName);
    const webEndpointUrl = `/api/github/release-assets/download?owner=${encodeURIComponent(
      owner
    )}&repo=${encodeURIComponent(repo)}&assetId=${params.assetId}&name=${encodeURIComponent(params.assetName)}`;
    const nativeApiPath = `/repos/${owner}/${repo}/releases/assets/${params.assetId}`;

    const { blob } = await githubApiClient.downloadBinaryWithProgress({
      webEndpointUrl,
      nativeApiPath,
      nativeAccept: 'application/octet-stream',
      onProgress: params.onProgress,
      signal: params.signal,
    });

    return saveBlobToSafOrDownloads({
      blob,
      filename: params.assetName,
      folder: params.folder,
    });
  },

  async downloadAndSaveSourceArchive(params: {
    repoFullName: string;
    ref: string;
    format: 'zip' | 'tar';
    folder?: SelectedSafFolder | null;
    onProgress?: (loadedBytes: number, totalBytes: number | null) => void;
    signal?: AbortSignal;
  }): Promise<SavedFileResult> {
    const { owner, repo } = splitRepo(params.repoFullName);
    const webEndpointUrl = `/api/github/source-archive/download?owner=${encodeURIComponent(
      owner
    )}&repo=${encodeURIComponent(repo)}&format=${params.format}&ref=${encodeURIComponent(params.ref)}`;
    const nativeApiPath = `/repos/${owner}/${repo}/${params.format === 'tar' ? 'tarball' : 'zipball'}/${encodeURIComponent(params.ref)}`;
    const filename = `${repo}-${params.ref.replace(/[^\w.-]+/g, '_')}.${params.format === 'tar' ? 'tar.gz' : 'zip'}`;

    const { blob } = await githubApiClient.downloadBinaryWithProgress({
      webEndpointUrl,
      nativeApiPath,
      onProgress: params.onProgress,
      signal: params.signal,
    });

    return saveBlobToSafOrDownloads({
      blob,
      filename,
      folder: params.folder,
    });
  },
};

// 13. Release Service
export const GitHubReleaseService = {
  async listReleases(repoFullName: string): Promise<GitHubRelease[]> {
    const { owner, repo } = splitRepo(repoFullName);
    const res = await githubApiClient.rest<Array<Record<string, unknown>>>({
      path: `/repos/${owner}/${repo}/releases?per_page=30`,
    });
    if (!res.ok || !Array.isArray(res.data)) return [];
    return res.data.map(mapRelease);
  },

  async createRelease(params: {
    repoFullName: string;
    tagName: string;
    name: string;
    body: string;
    targetCommitish?: string;
    draft?: boolean;
    prerelease?: boolean;
  }): Promise<{ ok: boolean; release?: GitHubRelease; error?: string }> {
    const { owner, repo } = splitRepo(params.repoFullName);
    const res = await githubApiClient.rest<Record<string, unknown>>({
      method: 'POST',
      path: `/repos/${owner}/${repo}/releases`,
      body: {
        tag_name: params.tagName.trim(),
        name: params.name.trim(),
        body: params.body,
        target_commitish: params.targetCommitish || undefined,
        draft: Boolean(params.draft),
        prerelease: Boolean(params.prerelease),
      },
    });
    if (!res.ok || !res.data) return { ok: false, error: res.error };
    return { ok: true, release: mapRelease(res.data) };
  },

  async updateRelease(params: {
    repoFullName: string;
    releaseId: number;
    patch: { name?: string; body?: string; draft?: boolean; prerelease?: boolean };
  }): Promise<{ ok: boolean; release?: GitHubRelease; error?: string }> {
    const { owner, repo } = splitRepo(params.repoFullName);
    const res = await githubApiClient.rest<Record<string, unknown>>({
      method: 'PATCH',
      path: `/repos/${owner}/${repo}/releases/${params.releaseId}`,
      body: params.patch,
    });
    if (!res.ok || !res.data) return { ok: false, error: res.error };
    return { ok: true, release: mapRelease(res.data) };
  },

  async deleteRelease(repoFullName: string, releaseId: number): Promise<{ ok: boolean; error?: string }> {
    const { owner, repo } = splitRepo(repoFullName);
    const res = await githubApiClient.rest({
      method: 'DELETE',
      path: `/repos/${owner}/${repo}/releases/${releaseId}`,
    });
    return { ok: res.ok, error: res.error };
  },
};

function mapRelease(r: Record<string, unknown>): GitHubRelease {
  const assetsRaw = Array.isArray(r.assets) ? (r.assets as Array<Record<string, unknown>>) : [];
  return {
    id: Number(r.id || 0),
    tagName: String(r.tag_name || ''),
    name: String(r.name || r.tag_name || ''),
    body: String(r.body || ''),
    draft: Boolean(r.draft),
    prerelease: Boolean(r.prerelease),
    createdAt: String(r.created_at || ''),
    publishedAt: r.published_at ? String(r.published_at) : undefined,
    htmlUrl: String(r.html_url || ''),
    authorLogin: (r.author as { login?: string } | undefined)?.login,
    assets: assetsRaw.map((a) => ({
      id: Number(a.id || 0),
      name: String(a.name || ''),
      size: Number(a.size || 0),
      downloadCount: Number(a.download_count || 0),
      contentType: String(a.content_type || 'application/octet-stream'),
      browserDownloadUrl: String(a.browser_download_url || ''),
      createdAt: String(a.created_at || ''),
    })),
  };
}

// 14. Issue Service
export const GitHubIssueService = {
  async listIssues(repoFullName: string, state: 'open' | 'closed' | 'all' = 'open'): Promise<GitHubIssue[]> {
    const { owner, repo } = splitRepo(repoFullName);
    const res = await githubApiClient.rest<Array<Record<string, unknown>>>({
      path: `/repos/${owner}/${repo}/issues?state=${state}&per_page=40`,
    });
    if (!res.ok || !Array.isArray(res.data)) return [];
    return res.data
      .filter((i) => !i.pull_request)
      .map((i) => ({
        id: Number(i.id || 0),
        number: Number(i.number || 0),
        title: String(i.title || ''),
        body: String(i.body || ''),
        state: i.state === 'closed' ? 'closed' : 'open',
        userLogin: String((i.user as { login?: string } | undefined)?.login || ''),
        labels: (Array.isArray(i.labels) ? i.labels : []).map((l: Record<string, unknown>) => ({
          name: String(l.name || ''),
          color: String(l.color || '64748b'),
        })),
        assignees: (Array.isArray(i.assignees) ? i.assignees : []).map((a: Record<string, unknown>) =>
          String(a.login || '')
        ),
        commentsCount: Number(i.comments || 0),
        createdAt: String(i.created_at || ''),
        updatedAt: String(i.updated_at || ''),
        htmlUrl: String(i.html_url || ''),
      }));
  },

  async createIssue(params: {
    repoFullName: string;
    title: string;
    body: string;
    labels?: string[];
    assignees?: string[];
  }): Promise<{ ok: boolean; issueUrl?: string; number?: number; error?: string }> {
    const { owner, repo } = splitRepo(params.repoFullName);
    const res = await githubApiClient.rest<Record<string, unknown>>({
      method: 'POST',
      path: `/repos/${owner}/${repo}/issues`,
      body: {
        title: params.title,
        body: params.body,
        ...(params.labels?.length ? { labels: params.labels } : {}),
        ...(params.assignees?.length ? { assignees: params.assignees } : {}),
      },
    });
    return {
      ok: res.ok,
      issueUrl: res.data?.html_url ? String(res.data.html_url) : undefined,
      number: res.data?.number ? Number(res.data.number) : undefined,
      error: res.error,
    };
  },

  async updateIssue(params: {
    repoFullName: string;
    issueNumber: number;
    patch: { title?: string; body?: string; state?: 'open' | 'closed'; labels?: string[]; assignees?: string[] };
  }): Promise<{ ok: boolean; error?: string }> {
    const { owner, repo } = splitRepo(params.repoFullName);
    const res = await githubApiClient.rest({
      method: 'PATCH',
      path: `/repos/${owner}/${repo}/issues/${params.issueNumber}`,
      body: params.patch,
    });
    return { ok: res.ok, error: res.error };
  },

  async listComments(repoFullName: string, issueNumber: number): Promise<GitHubComment[]> {
    const { owner, repo } = splitRepo(repoFullName);
    const res = await githubApiClient.rest<Array<Record<string, unknown>>>({
      path: `/repos/${owner}/${repo}/issues/${issueNumber}/comments?per_page=50`,
    });
    if (!res.ok || !Array.isArray(res.data)) return [];
    return res.data.map((c) => ({
      id: Number(c.id || 0),
      body: String(c.body || ''),
      userLogin: String((c.user as { login?: string } | undefined)?.login || ''),
      createdAt: String(c.created_at || ''),
    }));
  },

  async addComment(repoFullName: string, issueNumber: number, body: string): Promise<{ ok: boolean; error?: string }> {
    const { owner, repo } = splitRepo(repoFullName);
    const res = await githubApiClient.rest({
      method: 'POST',
      path: `/repos/${owner}/${repo}/issues/${issueNumber}/comments`,
      body: { body },
    });
    return { ok: res.ok, error: res.error };
  },
};

// 15. Pull Request Service
export const GitHubPullRequestService = {
  async listPullRequests(repoFullName: string, state: 'open' | 'closed' | 'all' = 'open'): Promise<GitHubPullRequest[]> {
    const { owner, repo } = splitRepo(repoFullName);
    const res = await githubApiClient.rest<Array<Record<string, unknown>>>({
      path: `/repos/${owner}/${repo}/pulls?state=${state}&per_page=40`,
    });
    if (!res.ok || !Array.isArray(res.data)) return [];
    return res.data.map(mapPullRequest);
  },

  async getPullRequestDetails(repoFullName: string, pullNumber: number): Promise<{
    pr: GitHubPullRequest | null;
    files: GitHubDiffFile[];
    error?: string;
  }> {
    const { owner, repo } = splitRepo(repoFullName);
    const [prRes, filesRes] = await Promise.all([
      githubApiClient.rest<Record<string, unknown>>({ path: `/repos/${owner}/${repo}/pulls/${pullNumber}` }),
      githubApiClient.rest<Array<Record<string, unknown>>>({
        path: `/repos/${owner}/${repo}/pulls/${pullNumber}/files?per_page=80`,
      }),
    ]);
    if (!prRes.ok || !prRes.data) return { pr: null, files: [], error: prRes.error };
    return {
      pr: mapPullRequest(prRes.data),
      files: Array.isArray(filesRes.data) ? filesRes.data.map(mapDiffFile) : [],
    };
  },

  async createPullRequest(params: {
    repoFullName: string;
    title: string;
    body: string;
    head: string;
    base: string;
  }): Promise<{ ok: boolean; pr?: GitHubPullRequest; error?: string }> {
    const { owner, repo } = splitRepo(params.repoFullName);
    const res = await githubApiClient.rest<Record<string, unknown>>({
      method: 'POST',
      path: `/repos/${owner}/${repo}/pulls`,
      body: {
        title: params.title,
        body: params.body,
        head: params.head,
        base: params.base,
      },
    });
    if (!res.ok || !res.data) return { ok: false, error: res.error };
    return { ok: true, pr: mapPullRequest(res.data) };
  },

  async submitReview(params: {
    repoFullName: string;
    pullNumber: number;
    event: 'COMMENT' | 'APPROVE' | 'REQUEST_CHANGES';
    body: string;
  }): Promise<{ ok: boolean; error?: string }> {
    const { owner, repo } = splitRepo(params.repoFullName);
    const res = await githubApiClient.rest({
      method: 'POST',
      path: `/repos/${owner}/${repo}/pulls/${params.pullNumber}/reviews`,
      body: { event: params.event, body: params.body },
    });
    return { ok: res.ok, error: res.error };
  },

  async mergePullRequest(params: {
    repoFullName: string;
    pullNumber: number;
    mergeMethod?: 'merge' | 'squash' | 'rebase';
    commitTitle?: string;
  }): Promise<{ ok: boolean; error?: string }> {
    const { owner, repo } = splitRepo(params.repoFullName);
    const res = await githubApiClient.rest({
      method: 'PUT',
      path: `/repos/${owner}/${repo}/pulls/${params.pullNumber}/merge`,
      body: {
        merge_method: params.mergeMethod || 'merge',
        ...(params.commitTitle ? { commit_title: params.commitTitle } : {}),
      },
    });
    return { ok: res.ok, error: res.error };
  },

  async closePullRequest(repoFullName: string, pullNumber: number): Promise<{ ok: boolean; error?: string }> {
    const { owner, repo } = splitRepo(repoFullName);
    const res = await githubApiClient.rest({
      method: 'PATCH',
      path: `/repos/${owner}/${repo}/pulls/${pullNumber}`,
      body: { state: 'closed' },
    });
    return { ok: res.ok, error: res.error };
  },
};

function mapPullRequest(p: Record<string, unknown>): GitHubPullRequest {
  const head = p.head as { ref?: string; sha?: string } | undefined;
  const base = p.base as { ref?: string } | undefined;
  return {
    id: Number(p.id || 0),
    number: Number(p.number || 0),
    title: String(p.title || ''),
    body: String(p.body || ''),
    state: p.state === 'closed' ? 'closed' : 'open',
    merged: Boolean(p.merged || p.merged_at),
    mergeable: typeof p.mergeable === 'boolean' ? p.mergeable : null,
    mergeableState: p.mergeable_state ? String(p.mergeable_state) : undefined,
    headRef: String(head?.ref || ''),
    headSha: String(head?.sha || ''),
    baseRef: String(base?.ref || ''),
    userLogin: String((p.user as { login?: string } | undefined)?.login || ''),
    createdAt: String(p.created_at || ''),
    updatedAt: String(p.updated_at || ''),
    htmlUrl: String(p.html_url || ''),
    additions: typeof p.additions === 'number' ? p.additions : undefined,
    deletions: typeof p.deletions === 'number' ? p.deletions : undefined,
    changedFiles: typeof p.changed_files === 'number' ? p.changed_files : undefined,
  };
}

// 16. Activity History Service
const activityListeners = new Set<(entries: GitHubActivityEntry[]) => void>();
let activityHistory: GitHubActivityEntry[] = [];

export const GitHubActivityService = {
  list(): GitHubActivityEntry[] {
    return activityHistory;
  },

  subscribe(fn: (entries: GitHubActivityEntry[]) => void): () => void {
    activityListeners.add(fn);
    return () => activityListeners.delete(fn);
  },

  start(input: {
    operation: string;
    repository?: string;
    workflow?: string;
    runId?: number;
  }): GitHubActivityEntry {
    const entry: GitHubActivityEntry = {
      id: `gh-act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      operation: input.operation,
      repository: input.repository,
      workflow: input.workflow,
      runId: input.runId,
      status: 'running',
      device: isCapacitorNativeApp() ? 'Android Device' : 'AetherNet Web',
      startedAt: Date.now(),
      progressPercent: null,
      lastUpdatedAt: Date.now(),
    };
    activityHistory = [entry, ...activityHistory].slice(0, 80);
    activityListeners.forEach((fn) => fn(activityHistory));
    return entry;
  },

  update(id: string, patch: Partial<GitHubActivityEntry>): void {
    activityHistory = activityHistory.map((item) =>
      item.id === id ? { ...item, ...patch, lastUpdatedAt: Date.now() } : item
    );
    activityListeners.forEach((fn) => fn(activityHistory));
  },

  clearFinished(): void {
    activityHistory = activityHistory.filter((item) => item.status === 'running');
    activityListeners.forEach((fn) => fn(activityHistory));
  },
};
