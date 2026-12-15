import { useEffect, useState } from 'react';
import {
  Archive,
  FolderGit2,
  GitBranch,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Trash2,
  Users,
} from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import { useGitHubStore } from '@/src/stores/useGitHubStore';
import {
  GitHubAccountService,
  GitHubActivityService,
  GitHubRepositoryService,
} from '@/src/services/github/services';
import { notificationManager } from '@/src/notifications/NotificationManager';

interface GitHubRepoSectionProps {
  mode: 'repos' | 'overview';
}

export function GitHubRepoSection({ mode }: GitHubRepoSectionProps) {
  const lang = useAppStore((s) => s.settings.language);
  const {
    authStatus,
    repos,
    selectedRepo,
    loadRepositories,
    selectRepository,
    setActiveSection,
  } = useGitHubStore();

  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [visibilityFilter, setVisibilityFilter] = useState<'all' | 'public' | 'private'>('all');
  const [ownerFilter, setOwnerFilter] = useState<'all' | 'orgs' | 'personal'>('all');

  // Create repository modal state
  const [showCreate, setShowCreate] = useState(false);
  const [orgs, setOrgs] = useState<Array<{ login: string }>>([]);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newPrivate, setNewPrivate] = useState(true);
  const [newOrg, setNewOrg] = useState('');

  // Overview/Settings state
  const [collaborators, setCollaborators] = useState<Array<{ login: string; roleName?: string }>>([]);
  const [editDesc, setEditDesc] = useState('');
  const [editDefaultBranch, setEditDefaultBranch] = useState('');
  const [editPrivate, setEditPrivate] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [showDeleteModal, setShowDeleteModal] = useState(false);

  useEffect(() => {
    if (authStatus?.connected && repos.length === 0) {
      setLoading(true);
      void loadRepositories().finally(() => setLoading(false));
    }
  }, [authStatus?.connected, loadRepositories, repos.length]);

  useEffect(() => {
    if (showCreate && authStatus?.connected) {
      void GitHubAccountService.listOrganizations().then((list) => setOrgs(list));
    }
  }, [showCreate, authStatus?.connected]);

  useEffect(() => {
    if (mode === 'overview' && selectedRepo) {
      setEditDesc(selectedRepo.description || '');
      setEditDefaultBranch(selectedRepo.defaultBranch || 'main');
      setEditPrivate(selectedRepo.private);
      void GitHubRepositoryService.listCollaborators(selectedRepo.fullName).then(setCollaborators);
    }
  }, [mode, selectedRepo]);

  const handleRefresh = async () => {
    setLoading(true);
    try {
      await loadRepositories(visibilityFilter);
    } finally {
      setLoading(false);
    }
  };

  const handleCreateRepo = async () => {
    if (!newName.trim()) return;
    setLoading(true);
    const act = GitHubActivityService.start({ operation: `Create Repo ${newName.trim()}` });
    const res = await GitHubRepositoryService.createRepository({
      name: newName.trim(),
      description: newDesc.trim(),
      isPrivate: newPrivate,
      org: newOrg || undefined,
    });
    setLoading(false);
    if (res.ok && res.repo) {
      GitHubActivityService.update(act.id, {
        status: 'completed',
        repository: res.repo.fullName,
        completedAt: Date.now(),
      });
      await loadRepositories();
      selectRepository(res.repo);
      setShowCreate(false);
      setNewName('');
      setNewDesc('');
      notificationManager.notify({
        level: 'success',
        title: lang === 'ar' ? `تم إنشاء ${res.repo.fullName}` : `Created ${res.repo.fullName}`,
      });
    } else {
      GitHubActivityService.update(act.id, { status: 'failed', error: res.error });
      notificationManager.notify({ level: 'error', title: res.error || 'Failed to create repository' });
    }
  };

  const handleSaveSettings = async () => {
    if (!selectedRepo) return;
    setLoading(true);
    const res = await GitHubRepositoryService.updateRepositorySettings(selectedRepo.fullName, {
      description: editDesc,
      default_branch: editDefaultBranch,
      private: editPrivate,
    });
    setLoading(false);
    if (res.ok && res.repo) {
      selectRepository(res.repo);
      await loadRepositories();
      notificationManager.notify({
        level: 'success',
        title: lang === 'ar' ? 'تم تحديث إعدادات المستودع' : 'Repository settings updated',
      });
    } else {
      notificationManager.notify({ level: 'error', title: res.error || 'Settings update failed' });
    }
  };

  const handleToggleArchive = async () => {
    if (!selectedRepo) return;
    const nextArchived = !selectedRepo.archived;
    setLoading(true);
    const res = await GitHubRepositoryService.updateRepositorySettings(selectedRepo.fullName, {
      archived: nextArchived,
    });
    setLoading(false);
    if (res.ok && res.repo) {
      selectRepository(res.repo);
      await loadRepositories();
      notificationManager.notify({
        level: 'success',
        title: nextArchived
          ? lang === 'ar'
            ? 'تمت أرشفة المستودع'
            : 'Repository archived'
          : lang === 'ar'
          ? 'تم فك أرشفة المستودع'
          : 'Repository unarchived',
      });
    } else {
      notificationManager.notify({ level: 'error', title: res.error || 'Archive action failed' });
    }
  };

  const handleDeleteRepo = async () => {
    if (!selectedRepo || deleteConfirmText.trim() !== selectedRepo.fullName) return;
    setLoading(true);
    const res = await GitHubRepositoryService.deleteRepository(selectedRepo.fullName);
    setLoading(false);
    setShowDeleteModal(false);
    setDeleteConfirmText('');
    if (res.ok) {
      selectRepository(null);
      await loadRepositories();
      setActiveSection('repos');
      notificationManager.notify({
        level: 'success',
        title: lang === 'ar' ? 'تم حذف المستودع نهائياً' : 'Repository deleted',
      });
    } else {
      notificationManager.notify({ level: 'error', title: res.error || 'Delete repository failed' });
    }
  };

  if (mode === 'overview') {
    if (!selectedRepo) {
      return (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400">
          {lang === 'ar'
            ? 'اختر مستودعاً من تبويب المستودعات لعرض تفاصيله وإعداداته.'
            : 'Select a repository first to inspect its details and settings.'}
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
                <FolderGit2 className="h-5 w-5 text-teal-600 dark:text-teal-400" />
                <span>{selectedRepo.fullName}</span>
                {selectedRepo.archived && (
                  <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                    ({lang === 'ar' ? 'مؤرشف' : 'Archived'})
                  </span>
                )}
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {[
                  selectedRepo.private ? (lang === 'ar' ? 'خاص' : 'Private') : (lang === 'ar' ? 'عام' : 'Public'),
                  `${lang === 'ar' ? 'الفرع الافتراضي:' : 'Default:'} ${selectedRepo.defaultBranch}`,
                  selectedRepo.language,
                  `${selectedRepo.stargazersCount} ★`,
                  `${selectedRepo.openIssuesCount} ${lang === 'ar' ? 'مشكلة مفتوحة' : 'open issues'}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setActiveSection('code')}
                className="min-h-[40px] rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {lang === 'ar' ? 'استعراض الكود' : 'Explore Code'}
              </button>
              <button
                type="button"
                onClick={() => setActiveSection('actions')}
                className="min-h-[40px] rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
              >
                {lang === 'ar' ? 'التحكم في Actions والـ APK' : 'Actions & APK Builds'}
              </button>
            </div>
          </div>
        </section>

        {/* Settings & Administration */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <Settings className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <span>{lang === 'ar' ? 'إعدادات المستودع' : 'Repository Settings'}</span>
          </h3>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {lang === 'ar' ? 'الوصف' : 'Description'}
              </label>
              <input
                type="text"
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                disabled={!selectedRepo.permissions?.admin}
                className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {lang === 'ar' ? 'الفرع الافتراضي (Default Branch)' : 'Default Branch'}
              </label>
              <input
                type="text"
                value={editDefaultBranch}
                onChange={(e) => setEditDefaultBranch(e.target.value)}
                disabled={!selectedRepo.permissions?.admin}
                className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div className="flex items-end">
              <label className="flex min-h-[42px] cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={editPrivate}
                  onChange={(e) => setEditPrivate(e.target.checked)}
                  disabled={!selectedRepo.permissions?.admin}
                  className="h-4 w-4 rounded border-slate-300 text-teal-600"
                />
                <span>{lang === 'ar' ? 'مستودع خاص (Private)' : 'Private Repository'}</span>
              </label>
            </div>
          </div>

          {selectedRepo.permissions?.admin ? (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleToggleArchive()}
                  disabled={loading}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300"
                >
                  <Archive className="h-3.5 w-3.5" />
                  <span>
                    {selectedRepo.archived
                      ? lang === 'ar'
                        ? 'فك الأرشفة'
                        : 'Unarchive'
                      : lang === 'ar'
                      ? 'أرشفة المستودع'
                      : 'Archive Repository'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowDeleteModal(true)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{lang === 'ar' ? 'حذف المستودع' : 'Delete Repository'}</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => void handleSaveSettings()}
                disabled={loading}
                className="min-h-[40px] rounded-xl bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
              >
                {lang === 'ar' ? 'حفظ التعديلات' : 'Save Settings'}
              </button>
            </div>
          ) : (
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              {lang === 'ar'
                ? 'صلاحيات الحساب الحالي لا تشمل إدارة إعدادات هذا المستودع (Admin مطلوب).'
                : 'Current permissions are read/write only; admin permission is required to modify repository settings.'}
            </p>
          )}
        </section>

        {/* Collaborators */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <Users className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <span>{lang === 'ar' ? 'المتعاونون والصلاحيات' : 'Collaborators & Permissions'}</span>
          </h3>
          {collaborators.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              {lang === 'ar'
                ? 'لا تتوفر قائمة متعاونين إضافيين أو تتطلب صلاحية Push/Admin.'
                : 'No collaborators returned (or requires push/admin permission).'}
            </p>
          ) : (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {collaborators.map((c) => (
                <div
                  key={c.login}
                  className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-800/50"
                >
                  <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                    @{c.login}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">{c.roleName || 'member'}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Explicit Repo Delete Confirmation Modal */}
        {showDeleteModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
            <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-5 shadow-2xl dark:border-rose-900/70 dark:bg-slate-900">
              <div className="flex items-start gap-3">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    {lang === 'ar' ? 'تأكيد حذف المستودع نهائياً' : 'Confirm Permanent Repository Deletion'}
                  </h4>
                  <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">
                    {lang === 'ar'
                      ? `اكتب "${selectedRepo.fullName}" بالضبط لتأكيد الحذف النهائي الذي لا يمكن التراجع عنه.`
                      : `Type "${selectedRepo.fullName}" exactly to confirm permanent deletion.`}
                  </p>
                </div>
              </div>
              <input
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder={selectedRepo.fullName}
                className="mt-3 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowDeleteModal(false);
                    setDeleteConfirmText('');
                  }}
                  className="min-h-[40px] rounded-xl border border-slate-200 px-4 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteRepo()}
                  disabled={deleteConfirmText.trim() !== selectedRepo.fullName || loading}
                  className="min-h-[40px] rounded-xl bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-45"
                >
                  {lang === 'ar' ? 'تأكيد الحذف النهائي' : 'Delete Permanently'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Repository List Browser
  const filteredRepos = repos.filter((r) => {
    const q = searchQuery.trim().toLowerCase();
    if (q && !r.fullName.toLowerCase().includes(q) && !r.description.toLowerCase().includes(q)) {
      return false;
    }
    if (visibilityFilter === 'public' && r.private) return false;
    if (visibilityFilter === 'private' && !r.private) return false;
    if (ownerFilter === 'orgs' && r.ownerType !== 'Organization') return false;
    if (ownerFilter === 'personal' && r.ownerType === 'Organization') return false;
    return true;
  });

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={lang === 'ar' ? 'ابحث باسم المستودع أو الوصف...' : 'Search repositories...'}
              className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 ps-9 pe-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <select
            value={visibilityFilter}
            onChange={(e) => setVisibilityFilter(e.target.value as 'all' | 'public' | 'private')}
            className="min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <option value="all">{lang === 'ar' ? 'الكل (عام وخاص)' : 'All visibility'}</option>
            <option value="public">{lang === 'ar' ? 'عام فقط' : 'Public'}</option>
            <option value="private">{lang === 'ar' ? 'خاص فقط' : 'Private'}</option>
          </select>

          <select
            value={ownerFilter}
            onChange={(e) => setOwnerFilter(e.target.value as 'all' | 'orgs' | 'personal')}
            className="min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <option value="all">{lang === 'ar' ? 'شخصي ومؤسسات' : 'All owners'}</option>
            <option value="personal">{lang === 'ar' ? 'شخصي' : 'Personal'}</option>
            <option value="orgs">{lang === 'ar' ? 'مؤسسات (Orgs)' : 'Organizations'}</option>
          </select>

          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={loading}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{lang === 'ar' ? 'تحديث' : 'Refresh'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
          >
            <Plus className="h-4 w-4" />
            <span>{lang === 'ar' ? 'مستودع جديد' : 'New Repo'}</span>
          </button>
        </div>

        {showCreate && (
          <div className="mt-4 rounded-xl border border-teal-200 bg-teal-50/50 p-4 dark:border-teal-900/60 dark:bg-teal-950/20">
            <h3 className="text-xs font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'إنشاء مستودع جديد على GitHub' : 'Create New GitHub Repository'}
            </h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={lang === 'ar' ? 'اسم المستودع (بدون مسافات)' : 'Repository name'}
                className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
              <select
                value={newOrg}
                onChange={(e) => setNewOrg(e.target.value)}
                className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                <option value="">{lang === 'ar' ? 'الحساب الشخصي' : 'Personal account'}</option>
                {orgs.map((o) => (
                  <option key={o.login} value={o.login}>
                    Org: {o.login}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder={lang === 'ar' ? 'وصف المستودع (اختياري)' : 'Description (optional)'}
                className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 sm:col-span-2 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={newPrivate}
                  onChange={(e) => setNewPrivate(e.target.checked)}
                />
                <span>{lang === 'ar' ? 'إنشاء كمستودع خاص (Private)' : 'Private repository'}</span>
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCreateRepo()}
                  disabled={!newName.trim() || loading}
                  className="min-h-[38px] rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-45"
                >
                  {lang === 'ar' ? 'إنشاء الآن' : 'Create Repository'}
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      <div className="grid gap-3 sm:grid-cols-2">
        {filteredRepos.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 sm:col-span-2 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400">
            {loading
              ? lang === 'ar'
                ? 'جاري تحميل المستودعات المصرح بها...'
                : 'Loading authorized repositories...'
              : lang === 'ar'
              ? 'لا توجد مستودعات مطابقة.'
              : 'No matching repositories found.'}
          </div>
        ) : (
          filteredRepos.map((repo) => {
            const active = selectedRepo?.fullName === repo.fullName;
            return (
              <div
                key={repo.id}
                className={`flex flex-col justify-between rounded-2xl border p-4 transition-colors ${
                  active
                    ? 'border-teal-600 bg-teal-50/60 dark:border-teal-500 dark:bg-teal-950/35'
                    : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900/80 dark:hover:bg-slate-800/60'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        selectRepository(repo);
                        setActiveSection('overview');
                      }}
                      className="text-start font-semibold text-slate-900 hover:text-teal-700 dark:text-white dark:hover:text-teal-400"
                    >
                      {repo.fullName}
                    </button>
                    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {repo.private && <Lock className="h-3 w-3" />}
                      {repo.private ? (lang === 'ar' ? 'خاص' : 'Private') : (lang === 'ar' ? 'عام' : 'Public')}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                    {repo.description || (lang === 'ar' ? 'بدون وصف' : 'No description')}
                  </p>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <div className="flex items-center gap-2 font-mono">
                    <GitBranch className="h-3.5 w-3.5" />
                    <span>{repo.defaultBranch}</span>
                    {repo.language && <span>· {repo.language}</span>}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        selectRepository(repo);
                        setActiveSection('code');
                      }}
                      className="min-h-[32px] rounded-lg border border-slate-200 px-2.5 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200"
                    >
                      {lang === 'ar' ? 'الملفات' : 'Code'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        selectRepository(repo);
                        setActiveSection('actions');
                      }}
                      className="min-h-[32px] rounded-lg bg-teal-700 px-2.5 font-medium text-white hover:bg-teal-800 dark:bg-teal-600"
                    >
                      Actions
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
