import { create } from 'zustand';
import type {
  GitHubActivityEntry,
  GitHubAuthStatus,
  GitHubRepo,
} from '@/src/services/github/types';
import {
  GitHubActivityService,
  GitHubAuthService,
  GitHubRepositoryService,
} from '@/src/services/github/services';
import type { SelectedSafFolder } from '@/src/services/androidStorageBridge';

export type GitHubWorkspaceSection =
  | 'account'
  | 'repos'
  | 'overview'
  | 'code'
  | 'branches'
  | 'actions'
  | 'artifacts'
  | 'releases'
  | 'issues'
  | 'pulls'
  | 'agent'
  | 'activity';

interface GitHubWorkspaceState {
  authStatus: GitHubAuthStatus | null;
  authLoading: boolean;
  repos: GitHubRepo[];
  selectedRepo: GitHubRepo | null;
  selectedBranch: string;
  selectedWorkflowId: number | null;
  selectedRunId: number | null;
  activeSection: GitHubWorkspaceSection;
  selectedSafFolder: SelectedSafFolder | null;
  activity: GitHubActivityEntry[];

  refreshAuthStatus: () => Promise<GitHubAuthStatus>;
  loadRepositories: (visibility?: 'all' | 'public' | 'private') => Promise<GitHubRepo[]>;
  selectRepository: (repo: GitHubRepo | null) => void;
  setSelectedBranch: (branch: string) => void;
  setSelectedWorkflowId: (id: number | null) => void;
  setSelectedRunId: (id: number | null) => void;
  setActiveSection: (section: GitHubWorkspaceSection) => void;
  setSelectedSafFolder: (folder: SelectedSafFolder | null) => void;
  disconnectAccount: () => Promise<void>;
}

export const useGitHubStore = create<GitHubWorkspaceState>((set, get) => {
  GitHubActivityService.subscribe((entries) => {
    set({ activity: entries });
  });

  return {
    authStatus: null,
    authLoading: false,
    repos: [],
    selectedRepo: null,
    selectedBranch: 'main',
    selectedWorkflowId: null,
    selectedRunId: null,
    activeSection: 'repos',
    selectedSafFolder: null,
    activity: GitHubActivityService.list(),

    async refreshAuthStatus() {
      set({ authLoading: true });
      try {
        const status = await GitHubAuthService.getStatus();
        set({ authStatus: status, authLoading: false });
        return status;
      } catch (err) {
        const fallback: GitHubAuthStatus = {
          connected: false,
          oauthConfigured: false,
          clientIdConfigured: false,
          callbackUrl: '',
          scopes: [],
          rateLimit: null,
          error: err instanceof Error ? err.message : 'Status check failed',
        };
        set({ authStatus: fallback, authLoading: false });
        return fallback;
      }
    },

    async loadRepositories(visibility = 'all') {
      const { repos } = await GitHubRepositoryService.listRepositories({ visibility });
      const current = get().selectedRepo;
      const matched = current ? repos.find((r) => r.fullName === current.fullName) ?? current : null;
      set({
        repos,
        selectedRepo: matched,
      });
      return repos;
    },

    selectRepository(repo) {
      set({
        selectedRepo: repo,
        selectedBranch: repo?.defaultBranch || 'main',
        selectedWorkflowId: null,
        selectedRunId: null,
      });
    },

    setSelectedBranch(branch) {
      set({ selectedBranch: branch });
    },

    setSelectedWorkflowId(id) {
      set({ selectedWorkflowId: id });
    },

    setSelectedRunId(id) {
      set({ selectedRunId: id });
    },

    setActiveSection(section) {
      set({ activeSection: section });
    },

    setSelectedSafFolder(folder) {
      set({ selectedSafFolder: folder });
    },

    async disconnectAccount() {
      await GitHubAuthService.disconnect();
      set({
        authStatus: {
          connected: false,
          oauthConfigured: get().authStatus?.oauthConfigured ?? false,
          clientIdConfigured: get().authStatus?.clientIdConfigured ?? false,
          callbackUrl: get().authStatus?.callbackUrl ?? '',
          scopes: [],
          rateLimit: null,
        },
        repos: [],
        selectedRepo: null,
        selectedWorkflowId: null,
        selectedRunId: null,
      });
    },
  };
});
