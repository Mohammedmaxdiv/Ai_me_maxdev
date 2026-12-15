/**
 * Backwards-compatible GitHub Integration facade.
 * Delegates exclusively to the secure modular GitHub services (never storing tokens in localStorage).
 */
import {
  GitHubAuthService,
  GitHubContentsService,
  GitHubIssueService,
  GitHubRepositoryService,
} from '@/src/services/github/services';

export type GitHubRepoItem = {
  id: number;
  name: string;
  fullName: string;
  description: string;
  private: boolean;
  htmlUrl: string;
  defaultBranch: string;
};

export type GitHubFileEntry = {
  path: string;
  type: 'file' | 'dir';
  sha: string;
  size?: number;
};

class GitHubIntegrationService {
  private currentRepo: string | null = null;

  getCurrentRepo(): string | null {
    return this.currentRepo;
  }

  setCurrentRepo(repoFullName: string) {
    this.currentRepo = repoFullName.trim();
  }

  async testConnection(token?: string): Promise<{ ok: boolean; username?: string; message?: string }> {
    if (token !== undefined && token.trim()) {
      const res = await GitHubAuthService.connectWithToken(token);
      return {
        ok: res.ok,
        username: res.status?.user?.login,
        message: res.error,
      };
    }
    const status = await GitHubAuthService.getStatus();
    return {
      ok: status.connected,
      username: status.user?.login,
      message: status.error,
    };
  }

  async listUserRepos(): Promise<GitHubRepoItem[]> {
    const { repos } = await GitHubRepositoryService.listRepositories();
    return repos;
  }

  async getRepoTree(repoFullName: string, branch = 'main'): Promise<GitHubFileEntry[]> {
    return GitHubContentsService.getTree(repoFullName, branch);
  }

  async commitFile(params: {
    repoFullName: string;
    path: string;
    content: string;
    message: string;
    branch?: string;
  }): Promise<{ ok: boolean; commitSha?: string; error?: string }> {
    return GitHubContentsService.commitFile({
      repoFullName: params.repoFullName,
      path: params.path,
      content: params.content,
      message: params.message,
      branch: params.branch || 'main',
    });
  }

  async createIssue(params: {
    repoFullName: string;
    title: string;
    body: string;
  }): Promise<{ ok: boolean; issueUrl?: string; error?: string }> {
    return GitHubIssueService.createIssue(params);
  }
}

export const githubIntegration = new GitHubIntegrationService();
