import { useEffect, useState } from 'react';
import { useAppStore } from '@/src/stores/useAppStore';
import { TopBar } from '@/src/components/TopBar';
import { SidebarDrawer } from '@/src/components/SidebarDrawer';
import { VoiceHandsFreeModal } from '@/src/components/VoiceHandsFreeModal';
import { ChatPage } from '@/src/pages/ChatPage';
import { ChatsPage } from '@/src/pages/ChatsPage';
import { ModelsPage } from '@/src/pages/ModelsPage';
import { PalsPage } from '@/src/pages/PalsPage';
import { BenchmarkPage } from '@/src/pages/BenchmarkPage';
import { MultiDevicePage } from '@/src/pages/MultiDevicePage';
import { ApiKeysPage } from '@/src/pages/ApiKeysPage';
import { FilesPage } from '@/src/pages/FilesPage';
import { TasksPage } from '@/src/pages/TasksPage';
import { GithubPage } from '@/src/pages/GithubPage';
import { SettingsPage } from '@/src/pages/SettingsPage';
import { useGitHubStore } from '@/src/stores/useGitHubStore';

export default function App() {
  const { initialized, activePage, initializeApp } = useAppStore();
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [genDrawerOpen, setGenDrawerOpen] = useState(false);

  useEffect(() => {
    void initializeApp();
    void useGitHubStore.getState().refreshAuthStatus();
  }, [initializeApp]);

  if (!initialized) {
    return (
      <div className="flex h-dvh items-center justify-center bg-slate-50 dark:bg-[#0B0F17]">
        <div className="text-sm font-medium text-slate-600 dark:text-slate-300">
          AetherNet AI
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-slate-50 text-slate-900 dark:bg-[#0B0F17] dark:text-slate-100">
      <TopBar
        onOpenVoiceHandsFree={() => setVoiceModalOpen(true)}
        onOpenGenerationSettings={() => setGenDrawerOpen(true)}
      />
      <SidebarDrawer />

      {activePage === 'chat' && (
        <ChatPage
          genDrawerOpen={genDrawerOpen}
          setGenDrawerOpen={setGenDrawerOpen}
          onOpenVoiceHandsFree={() => setVoiceModalOpen(true)}
        />
      )}
      {activePage === 'chats' && <ChatsPage />}
      {activePage === 'models' && <ModelsPage />}
      {activePage === 'pals' && <PalsPage />}
      {activePage === 'benchmark' && <BenchmarkPage />}
      {activePage === 'github' && <GithubPage />}
      {activePage === 'tasks' && <TasksPage />}
      {activePage === 'multi-device' && <MultiDevicePage />}
      {activePage === 'api-keys' && <ApiKeysPage />}
      {activePage === 'files' && <FilesPage />}
      {activePage === 'settings' && <SettingsPage />}

      <VoiceHandsFreeModal open={voiceModalOpen} onClose={() => setVoiceModalOpen(false)} />
    </div>
  );
}
