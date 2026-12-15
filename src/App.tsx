import { useEffect } from 'react';
import { useAppStore } from '@/src/stores/useAppStore';
import { TopBar } from '@/src/components/TopBar';
import { SidebarDrawer } from '@/src/components/SidebarDrawer';
import { ChatPage } from '@/src/pages/ChatPage';
import { ChatsPage } from '@/src/pages/ChatsPage';
import { MultiDevicePage } from '@/src/pages/MultiDevicePage';
import { ApiKeysPage } from '@/src/pages/ApiKeysPage';
import { FilesPage } from '@/src/pages/FilesPage';
import { TasksPage } from '@/src/pages/TasksPage';
import { GithubPage } from '@/src/pages/GithubPage';
import { SettingsPage } from '@/src/pages/SettingsPage';
import { useGitHubStore } from '@/src/stores/useGitHubStore';

export default function App() {
  const { initialized, activePage, initializeApp } = useAppStore();

  useEffect(() => {
    void initializeApp();
    void useGitHubStore.getState().refreshAuthStatus();
  }, [initializeApp]);

  if (!initialized) {
    return (
      <div className="flex h-dvh items-center justify-center bg-slate-50 dark:bg-[#0B0F17]">
        <div className="text-sm font-medium text-slate-500 dark:text-slate-400">
          AetherNet AI
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-slate-50 text-slate-900 dark:bg-[#0B0F17] dark:text-slate-100">
      <TopBar />
      <SidebarDrawer />

      {activePage === 'chat' && <ChatPage />}
      {activePage === 'chats' && <ChatsPage />}
      {activePage === 'github' && <GithubPage />}
      {activePage === 'tasks' && <TasksPage />}
      {activePage === 'multi-device' && <MultiDevicePage />}
      {activePage === 'api-keys' && <ApiKeysPage />}
      {activePage === 'files' && <FilesPage />}
      {activePage === 'settings' && <SettingsPage />}
    </div>
  );
}
