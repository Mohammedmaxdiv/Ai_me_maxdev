import { useEffect } from 'react';
import {
  Activity,
  Bot,
  CircleDot,
  FileCode2,
  FolderGit2,
  GitBranch,
  Github,
  GitPullRequest,
  Package,
  Play,
  Settings,
  ShieldCheck,
  Tag,
} from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import { useGitHubStore, type GitHubWorkspaceSection } from '@/src/stores/useGitHubStore';
import { GitHubAuthPanel } from '@/src/components/github/GitHubAuthPanel';
import { GitHubRepoSection } from '@/src/components/github/GitHubRepoSection';
import { GitHubCodeSection } from '@/src/components/github/GitHubCodeSection';
import { GitHubGitSection } from '@/src/components/github/GitHubGitSection';
import { GitHubActionsSection } from '@/src/components/github/GitHubActionsSection';
import { GitHubArtifactsSection } from '@/src/components/github/GitHubArtifactsSection';
import { GitHubCollabSection } from '@/src/components/github/GitHubCollabSection';
import { GitHubAgentAndActivitySection } from '@/src/components/github/GitHubAgentAndActivitySection';

export function GithubPage() {
  const lang = useAppStore((s) => s.settings.language);
  const {
    authStatus,
    selectedRepo,
    selectedBranch,
    activeSection,
    setActiveSection,
    refreshAuthStatus,
  } = useGitHubStore();

  useEffect(() => {
    void refreshAuthStatus();
  }, [refreshAuthStatus]);

  const connected = Boolean(authStatus?.connected);

  const navTabs: Array<{
    id: GitHubWorkspaceSection;
    labelAr: string;
    labelEn: string;
    icon: typeof Github;
    requiresAuth?: boolean;
  }> = [
    { id: 'account', labelAr: 'الحساب والأمان', labelEn: 'Account', icon: ShieldCheck },
    { id: 'repos', labelAr: 'المستودعات', labelEn: 'Repositories', icon: FolderGit2, requiresAuth: true },
    { id: 'overview', labelAr: 'التفاصيل', labelEn: 'Overview', icon: Settings, requiresAuth: true },
    { id: 'code', labelAr: 'الكود والملفات', labelEn: 'Code', icon: FileCode2, requiresAuth: true },
    { id: 'branches', labelAr: 'الفروع والالتزامات', labelEn: 'Git', icon: GitBranch, requiresAuth: true },
    { id: 'actions', labelAr: 'Actions والسجلات', labelEn: 'Actions', icon: Play, requiresAuth: true },
    { id: 'artifacts', labelAr: 'مخرجات APK/ZIP', labelEn: 'Artifacts', icon: Package, requiresAuth: true },
    { id: 'releases', labelAr: 'الإصدارات', labelEn: 'Releases', icon: Tag, requiresAuth: true },
    { id: 'issues', labelAr: 'المشاكل', labelEn: 'Issues', icon: CircleDot, requiresAuth: true },
    { id: 'pulls', labelAr: 'طلبات السحب', labelEn: 'PRs', icon: GitPullRequest, requiresAuth: true },
    { id: 'agent', labelAr: 'وكيل الذكاء', labelEn: 'AI Agent', icon: Bot, requiresAuth: true },
    { id: 'activity', labelAr: 'النشاط المباشر', labelEn: 'Activity', icon: Activity },
  ];

  const effectiveSection: GitHubWorkspaceSection =
    !connected && navTabs.find((t) => t.id === activeSection)?.requiresAuth
      ? 'account'
      : activeSection;

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      {/* Compact Workspace Header & Context Bar */}
      <div className="shrink-0 border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-[#0F1520] sm:px-6">
        <div className="mx-auto max-w-6xl">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Github className="h-5 w-5 text-slate-900 dark:text-white" />
              <h1 className="text-base font-bold text-slate-900 dark:text-white sm:text-lg">
                {lang === 'ar' ? 'مساحة عمل GitHub الكاملة' : 'GitHub Development Workspace'}
              </h1>
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {connected ? (
                <span className="font-mono text-teal-700 dark:text-teal-400">
                  @{authStatus?.user?.login}
                  {selectedRepo ? ` · ${selectedRepo.fullName} (${selectedBranch})` : ''}
                </span>
              ) : (
                <span>{lang === 'ar' ? 'غير متصل بعد' : 'Not connected'}</span>
              )}
            </div>
          </div>

          {/* Scrollable Single-Line Section Tabs */}
          <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
            {navTabs.map((tab) => {
              const Icon = tab.icon;
              const disabled = Boolean(tab.requiresAuth && !connected);
              const active = effectiveSection === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => setActiveSection(tab.id)}
                  className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-medium whitespace-nowrap transition-colors disabled:opacity-40 ${
                    active
                      ? 'bg-teal-700 text-white dark:bg-teal-600'
                      : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{lang === 'ar' ? tab.labelAr : tab.labelEn}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Scrollable Workspace Content */}
      <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        <div className="mx-auto max-w-6xl">
          {effectiveSection === 'account' && <GitHubAuthPanel />}
          {effectiveSection === 'repos' && <GitHubRepoSection mode="repos" />}
          {effectiveSection === 'overview' && <GitHubRepoSection mode="overview" />}
          {effectiveSection === 'code' && <GitHubCodeSection />}
          {effectiveSection === 'branches' && <GitHubGitSection />}
          {effectiveSection === 'actions' && <GitHubActionsSection />}
          {effectiveSection === 'artifacts' && <GitHubArtifactsSection />}
          {effectiveSection === 'releases' && <GitHubCollabSection mode="releases" />}
          {effectiveSection === 'issues' && <GitHubCollabSection mode="issues" />}
          {effectiveSection === 'pulls' && <GitHubCollabSection mode="pulls" />}
          {effectiveSection === 'agent' && <GitHubAgentAndActivitySection mode="agent" />}
          {effectiveSection === 'activity' && <GitHubAgentAndActivitySection mode="activity" />}
        </div>
      </div>
    </div>
  );
}
