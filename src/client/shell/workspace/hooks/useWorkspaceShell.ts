import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useAppBranding } from '../../../context/AppBrandingContext';
import { useMediaQuery } from '../../../hooks/useBrowserHooks';
import { useSessions } from '../../../features/chat/hooks/useSessions';
import { useChatStream } from '../../../features/chat/hooks/useChatStream';
import { useChatTurn } from '../../../features/chat/hooks/useChatTurn';
import type { AuthMode } from '../../../features/auth/AuthModal';
import type { ActiveModal } from '../WorkspaceModals';
import { useWorkspaceAuth } from './useWorkspaceAuth';
import { useUserPreferences } from './useUserPreferences';
import { useWorkspaceMetadata } from './useWorkspaceMetadata';

export function useWorkspaceShell() {
  const branding = useAppBranding();
  const isMobile = useMediaQuery('(max-width: 767px)');
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const isSidebarOpen = isMobile ? mobileDrawerOpen : desktopSidebarOpen;
  const toggleSidebar = useCallback(() => {
    if (isMobile) {
      setMobileDrawerOpen((prev) => !prev);
    } else {
      setDesktopSidebarOpen((prev) => !prev);
    }
  }, [isMobile]);

  const closeSidebarOnMobile = useCallback(() => {
    if (isMobile) setMobileDrawerOpen(false);
  }, [isMobile]);

  const [draftModel, setDraftModel] = useState('');
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const { activeUserId, currentUser, userHydrated, handleAuthSuccess, handleLogout } =
    useWorkspaceAuth();
  const [modal, setModal] = useState<ActiveModal>({ type: 'none' });
  const openModal = useCallback((type: Exclude<ActiveModal['type'], 'none' | 'auth'>) => {
    setModal({ type });
  }, []);
  const openAuthModal = useCallback((mode: AuthMode) => {
    setModal({ type: 'auth', mode });
  }, []);
  const closeModal = useCallback(() => {
    setModal({ type: 'none' });
  }, []);

  const {
    sessions,
    activeSessionId,
    activeSession,
    messages,
    fetchDbSessions,
    handleNewSession,
    handleSelectSession,
    handleDeleteSession,
    handleUpdateSessionModel,
    updateSessionMessages,
    transformSessions,
  } = useSessions(activeUserId);

  const { isLoading, streamChat, abortStream } = useChatStream();

  const {
    mcpData,
    availableSkills,
    availableModels,
    serverDefaultModel,
    automationsCount,
    refreshSkillsList,
    refreshModelsList,
    refreshAutomationsCount,
  } = useWorkspaceMetadata(activeUserId, userHydrated, fetchDbSessions);

  const defaultMcpNames = useMemo(() => Object.keys(mcpData.servers || {}), [mcpData.servers]);
  const defaultSkillNames = useMemo(
    () => availableSkills.filter((s) => s.is_system || s.is_public).map((s) => s.name),
    [availableSkills]
  );

  const {
    customMcps,
    activeMcpNames,
    activeSkillNames,
    userSettings,
    setUserSettings,
    toggleSkillActive,
    saveCustomMcp,
    deleteCustomMcp,
    toggleMcpActive,
  } = useUserPreferences(activeUserId, defaultMcpNames, defaultSkillNames);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const defaultChatModel = userSettings.model || serverDefaultModel;
  const activeChatModel = activeSession?.model || draftModel || defaultChatModel;

  const handleSelectChatModel = useCallback(
    (nextModel: string) => {
      const cleanModel = nextModel.trim();
      if (!cleanModel) return;
      setDraftModel(cleanModel);
      if (activeSessionId) {
        handleUpdateSessionModel(activeSessionId, cleanModel);
      }
    },
    [activeSessionId, handleUpdateSessionModel]
  );

  const handleSelectSessionSafe = useCallback(
    async (id: string) => {
      if (id !== activeSessionId && isLoading) abortStream();
      setDraftModel('');
      await handleSelectSession(id);
      closeSidebarOnMobile();
    },
    [activeSessionId, isLoading, abortStream, handleSelectSession, closeSidebarOnMobile]
  );

  const handleNewSessionSafe = useCallback(async () => {
    if (isLoading) abortStream();
    setDraftModel('');
    await handleNewSession('New chat', defaultChatModel);
    closeSidebarOnMobile();
  }, [isLoading, abortStream, handleNewSession, defaultChatModel, closeSidebarOnMobile]);

  const handleDeleteSessionSafe = useCallback(
    async (id: string) => {
      if (id === activeSessionId && isLoading) abortStream(id);
      await handleDeleteSession(id);
    },
    [activeSessionId, isLoading, abortStream, handleDeleteSession]
  );

  const handleStopStream = useCallback(() => {
    abortStream(activeSessionId);
  }, [abortStream, activeSessionId]);

  const handleLogoutSafe = useCallback(() => {
    abortStream(activeSessionId);
    setDraftModel('');
    handleLogout();
    openAuthModal('login');
    closeSidebarOnMobile();
  }, [abortStream, activeSessionId, handleLogout, openAuthModal, closeSidebarOnMobile]);

  const handleSend = useChatTurn({
    isLoading,
    sessions,
    activeSessionId,
    handleNewSession,
    updateSessionMessages,
    transformSessions,
    streamChat,
    customMcps,
    activeMcpNames,
    activeSkillNames,
    activeModel: activeChatModel,
    userSettings,
  });

  const activeSessionTitle = sessions.find((s) => s.id === activeSessionId)?.title || branding.name;

  return {
    isMobile,
    isSidebarOpen,
    toggleSidebar,
    closeSidebarOnMobile,
    setMobileDrawerOpen,
    messagesEndRef,
    activeUserId,
    currentUser,
    handleAuthSuccess,
    modal,
    openModal,
    openAuthModal,
    closeModal,
    sessions,
    activeSessionId,
    messages,
    isLoading,
    abortStream: handleStopStream,
    mcpData,
    availableSkills,
    availableModels,
    automationsCount,
    refreshSkillsList,
    refreshModelsList,
    refreshAutomationsCount,
    fetchDbSessions,
    customMcps,
    activeMcpNames,
    activeSkillNames,
    userSettings,
    setUserSettings,
    toggleSkillActive,
    saveCustomMcp,
    deleteCustomMcp,
    toggleMcpActive,
    defaultChatModel,
    activeChatModel,
    activeSessionTitle,
    handleSelectChatModel,
    handleSelectSessionSafe,
    handleNewSessionSafe,
    handleDeleteSessionSafe,
    handleLogoutSafe,
    handleSend,
  };
}
