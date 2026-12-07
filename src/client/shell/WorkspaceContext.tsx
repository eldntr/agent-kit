'use client';

import type React from 'react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { AIMessage, Interrupt, Message, ToolCallWithResult } from '@langchain/langgraph-sdk';
import {
  buildStorageKey,
  DEFAULT_USER_SETTINGS,
  type ChatAttachment,
  type ChatSession,
  type CustomMcpServer,
  type McpServerBase,
  type McpToolsStatusResponse,
  type ModelCatalogItem,
  type PendingToolApproval,
  type SkillItem,
  type UserProfile,
  type UserSettings,
} from '../../shared';
import { authApi, automationsApi, getUserIdStorageKey, mcpApi, modelsApi, skillsApi } from '../api';
import { useAppBranding } from './AppBrandingContext';
import type { AuthMode } from '../auth/AuthModal';
import { type ActiveTurnMeta, useChatEngine } from '../chat/hooks/useChatEngine';
import { useSessions } from '../chat/hooks/useSessions';
import { DEFAULT_MODEL_ID, FALLBACK_MODELS } from '../models/models';
import { useLocalStorage, useMediaQuery } from '../useBrowserHooks';

export type ActiveModal =
  | { type: 'none' }
  | { type: 'mcp' }
  | { type: 'skills' }
  | { type: 'settings' }
  | { type: 'automations' }
  | { type: 'auth'; mode: AuthMode };

const EMPTY_MCP: McpToolsStatusResponse = { servers: {}, tools: [], total_tools: 0 };

export interface WorkspaceContextValue {
  isMobile: boolean;
  isSidebarOpen: boolean;
  toggleSidebar: () => void;
  closeSidebarOnMobile: () => void;
  setMobileDrawerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  activeUserId: string;
  currentUser: UserProfile | null;
  handleAuthSuccess: (user: UserProfile) => void;
  handleLogoutSafe: () => void;
  modal: ActiveModal;
  openModal: (type: Exclude<ActiveModal['type'], 'none' | 'auth'>) => void;
  openAuthModal: (mode: AuthMode) => void;
  closeModal: () => void;
  sessions: ChatSession[];
  activeSessionId: string | null;
  messages: Message[];
  interrupts: Interrupt<PendingToolApproval>[];
  getToolCallsForMessage: (msg: AIMessage) => ToolCallWithResult[];
  turnMeta: ActiveTurnMeta;
  attachmentsByMsgId: Record<string, ChatAttachment[]>;
  streamError: string | null;
  canRetry: boolean;
  isLoading: boolean;
  hasPendingApproval: boolean;
  abortStream: () => void;
  mcpData: McpToolsStatusResponse;
  availableSkills: SkillItem[];
  availableModels: ModelCatalogItem[];
  automationsCount: number;
  refreshSkillsList: (signal?: AbortSignal) => Promise<void>;
  refreshModelsList: (signal?: AbortSignal) => Promise<void>;
  refreshAutomationsCount: (signal?: AbortSignal) => Promise<void>;
  fetchDbSessions: (signal?: AbortSignal) => Promise<void>;
  customMcps: CustomMcpServer[];
  activeMcpNames: string[];
  activeSkillNames: string[];
  userSettings: UserSettings;
  setUserSettings: (next: UserSettings | ((prev: UserSettings) => UserSettings)) => void;
  toggleSkillActive: (skillName: string) => void;
  saveCustomMcp: (mcp: CustomMcpServer) => void;
  deleteCustomMcp: (name: string) => void;
  toggleMcpActive: (mcp: McpServerBase) => void;
  defaultChatModel: string;
  activeChatModel: string;
  activeSessionTitle: string;
  handleSelectChatModel: (nextModel: string) => void;
  handleSelectSessionSafe: (id: string) => Promise<void>;
  handleNewSessionSafe: () => Promise<void>;
  handleDeleteSessionSafe: (id: string) => Promise<void>;
  handleSend: (promptText?: string, attachments?: ChatAttachment[]) => Promise<boolean>;
  handleRetry: () => Promise<void>;
  handleResolveApproval: (
    approvalId: string,
    approved: boolean,
    note?: string,
    tool?: string
  ) => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}

export function WorkspaceProvider({
  children,
  initialThreadId,
}: {
  children: React.ReactNode;
  initialThreadId?: string;
}) {
  const branding = useAppBranding();
  const userKey = getUserIdStorageKey(branding.storagePrefix);
  const isMobile = useMediaQuery('(max-width: 767px)');
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const isSidebarOpen = isMobile ? mobileDrawerOpen : desktopSidebarOpen;
  const toggleSidebar = useCallback(
    () => (isMobile ? setMobileDrawerOpen((p) => !p) : setDesktopSidebarOpen((p) => !p)),
    [isMobile]
  );
  const closeSidebarOnMobile = useCallback(() => {
    if (isMobile) setMobileDrawerOpen(false);
  }, [isMobile]);

  const [draftModel, setDraftModel] = useState('');
  const [activeUserId, setActiveUserId] = useState('default');
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [userHydrated, setUserHydrated] = useState(false);
  const [modal, setModal] = useState<ActiveModal>({ type: 'none' });
  const openModal = useCallback(
    (type: Exclude<ActiveModal['type'], 'none' | 'auth'>) => setModal({ type }),
    []
  );
  const openAuthModal = useCallback((mode: AuthMode) => setModal({ type: 'auth', mode }), []);
  const closeModal = useCallback(() => setModal({ type: 'none' }), []);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(userKey);
      if (saved) setActiveUserId(saved);
    } catch {
      // ignore
    } finally {
      setUserHydrated(true);
    }
  }, [userKey]);

  useEffect(() => {
    if (!userHydrated) return;
    const ctrl = new AbortController();
    authApi
      .getMe(ctrl.signal)
      .then((res) => {
        if (res?.authenticated && res.user?.username) {
          if (res.user.username !== activeUserId) {
            try {
              window.localStorage.setItem(userKey, res.user.username);
            } catch {
              // ignore
            }
            setActiveUserId(res.user.username);
          }
          setCurrentUser(res.user);
        } else if (res?.user) {
          setCurrentUser(res.user);
        }
      })
      .catch((err) => {
        if ((err as Error)?.name === 'AbortError') return;
        setCurrentUser(null);
        if (activeUserId !== 'default') {
          try {
            window.localStorage.removeItem(userKey);
          } catch {
            // ignore
          }
          setActiveUserId('default');
        }
      });
    return () => ctrl.abort();
  }, [activeUserId, userHydrated, userKey]);

  const handleAuthSuccess = useCallback(
    (user: UserProfile) => {
      setCurrentUser(user);
      try {
        window.localStorage.setItem(userKey, user.username);
      } catch {
        // ignore
      }
      setActiveUserId(user.username);
    },
    [userKey]
  );

  const {
    sessions,
    activeSessionId,
    activeSession,
    loadSessionMessages,
    fetchDbSessions,
    handleNewSession,
    handleSelectSession,
    handleDeleteSession,
    handleUpdateSessionModel,
    transformSessions,
  } = useSessions(activeUserId, initialThreadId);

  const [mcpData, setMcpData] = useState<McpToolsStatusResponse>(EMPTY_MCP);
  const [availableSkills, setAvailableSkills] = useState<SkillItem[]>([]);
  const [availableModels, setAvailableModels] = useState<ModelCatalogItem[]>(FALLBACK_MODELS);
  const [serverDefaultModel, setServerDefaultModel] = useState(DEFAULT_MODEL_ID);
  const [automationsCount, setAutomationsCount] = useState(0);

  const refreshSkillsList = useCallback(async (signal?: AbortSignal) => {
    try {
      const data = await skillsApi.listSkills(signal);
      if (Array.isArray(data?.skills)) setAvailableSkills(data.skills);
    } catch {
      // ignore
    }
  }, []);

  const refreshModelsList = useCallback(async (signal?: AbortSignal) => {
    try {
      const data = await modelsApi.listModels(signal);
      if (Array.isArray(data?.models) && data.models.length > 0) setAvailableModels(data.models);
      if (data?.default_model?.trim()) setServerDefaultModel(data.default_model.trim());
    } catch {
      // ignore
    }
  }, []);

  const refreshAutomationsCount = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await automationsApi.listAutomations(signal);
      if (res?.automations) setAutomationsCount(res.automations.filter((a) => a.is_active).length);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!userHydrated) return;
    const ctrl = new AbortController();
    mcpApi
      .getMcpToolsStatus(ctrl.signal)
      .then(setMcpData)
      .catch(() => {});
    void refreshSkillsList(ctrl.signal);
    void refreshModelsList(ctrl.signal);
    void refreshAutomationsCount(ctrl.signal);
    void fetchDbSessions(ctrl.signal);
    return () => ctrl.abort();
  }, [
    userHydrated,
    activeUserId,
    fetchDbSessions,
    refreshSkillsList,
    refreshModelsList,
    refreshAutomationsCount,
  ]);

  const defaultMcpNames = useMemo(() => Object.keys(mcpData.servers || {}), [mcpData.servers]);
  const defaultSkillNames = useMemo(
    () => availableSkills.filter((s) => s.is_system || s.is_public).map((s) => s.name),
    [availableSkills]
  );

  const [customMcps, setCustomMcps] = useLocalStorage<CustomMcpServer[]>(
    buildStorageKey(branding.storagePrefix, 'custom_mcps'),
    []
  );
  const [storedMcps, setStoredMcps] = useLocalStorage<string[] | null>(
    buildStorageKey(branding.storagePrefix, 'active_mcp_names'),
    null
  );
  const [storedSkills, setStoredSkills] = useLocalStorage<string[] | null>(
    buildStorageKey(branding.storagePrefix, `active_skills_${activeUserId}`),
    null
  );
  const [storedSettings, setUserSettings] = useLocalStorage<UserSettings>(
    buildStorageKey(branding.storagePrefix, `settings_${activeUserId}`),
    DEFAULT_USER_SETTINGS
  );

  const userSettings: UserSettings = {
    ...DEFAULT_USER_SETTINGS,
    ...(storedSettings || {}),
    fallback_models: Array.isArray(storedSettings?.fallback_models)
      ? storedSettings.fallback_models
      : DEFAULT_USER_SETTINGS.fallback_models,
    approval_mode:
      storedSettings?.approval_mode === 'off' ||
      storedSettings?.approval_mode === 'side_effects' ||
      storedSettings?.approval_mode === 'all'
        ? storedSettings.approval_mode
        : DEFAULT_USER_SETTINGS.approval_mode,
  };

  const activeMcpNames = storedMcps ?? defaultMcpNames;
  const activeSkillNames = storedSkills ?? defaultSkillNames;

  const toggleSkillActive = useCallback(
    (name: string) =>
      setStoredSkills((p) => {
        const base = p ?? defaultSkillNames;
        return base.includes(name) ? base.filter((s) => s !== name) : [...base, name];
      }),
    [setStoredSkills, defaultSkillNames]
  );

  const toggleMcpActive = useCallback(
    (mcp: McpServerBase) =>
      setStoredMcps((p) => {
        const base = p ?? defaultMcpNames;
        return base.includes(mcp.name) ? base.filter((n) => n !== mcp.name) : [...base, mcp.name];
      }),
    [setStoredMcps, defaultMcpNames]
  );

  const saveCustomMcp = useCallback(
    (newMcp: CustomMcpServer) => {
      setCustomMcps((p) => {
        const idx = p.findIndex((m) => m.name === newMcp.name);
        if (idx === -1) return [...p, newMcp];
        const copy = [...p];
        copy[idx] = newMcp;
        return copy;
      });
      setStoredMcps((p) => {
        const base = p ?? defaultMcpNames;
        return base.includes(newMcp.name) ? base : [...base, newMcp.name];
      });
    },
    [setCustomMcps, setStoredMcps, defaultMcpNames]
  );

  const deleteCustomMcp = useCallback(
    (name: string) => {
      setCustomMcps((p) => p.filter((m) => m.name !== name));
      setStoredMcps((p) => (p ?? defaultMcpNames).filter((n) => n !== name));
    },
    [setCustomMcps, setStoredMcps, defaultMcpNames]
  );

  const defaultChatModel = userSettings.model || serverDefaultModel;
  const activeChatModel = activeSession?.model || draftModel || defaultChatModel;

  const {
    messages,
    interrupts,
    getToolCallsForMessage,
    turnMeta,
    attachmentsByMsgId,
    streamError,
    canRetry,
    isLoading,
    hasPendingApproval,
    handleSend,
    handleRetry,
    handleResolveApproval,
    abortStream,
  } = useChatEngine({
    sessions,
    activeSession,
    activeSessionId,
    handleNewSession,
    loadSessionMessages,
    transformSessions,
    customMcps,
    activeMcpNames,
    activeSkillNames,
    activeModel: activeChatModel,
    userSettings,
  });

  const handleStopStream = useCallback(
    () => abortStream(activeSessionId),
    [abortStream, activeSessionId]
  );

  const handleSelectChatModel = useCallback(
    (next: string) => {
      const clean = next.trim();
      if (!clean) return;
      setDraftModel(clean);
      if (activeSessionId) void handleUpdateSessionModel(activeSessionId, clean);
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

  const handleLogoutSafe = useCallback(() => {
    abortStream(activeSessionId);
    setDraftModel('');
    void authApi.logout().catch(() => {});
    try {
      window.localStorage.removeItem(userKey);
    } catch {
      // ignore
    }
    setCurrentUser(null);
    setActiveUserId('default');
    openAuthModal('login');
    closeSidebarOnMobile();
  }, [abortStream, activeSessionId, userKey, openAuthModal, closeSidebarOnMobile]);

  const activeSessionTitle = activeSession?.title || branding.name;

  return (
    <WorkspaceContext.Provider
      value={{
        isMobile,
        isSidebarOpen,
        toggleSidebar,
        closeSidebarOnMobile,
        setMobileDrawerOpen,
        activeUserId,
        currentUser,
        handleAuthSuccess,
        handleLogoutSafe,
        modal,
        openModal,
        openAuthModal,
        closeModal,
        sessions,
        activeSessionId,
        messages,
        interrupts,
        getToolCallsForMessage,
        turnMeta,
        attachmentsByMsgId,
        streamError,
        canRetry,
        isLoading,
        hasPendingApproval,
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
        handleSend,
        handleRetry,
        handleResolveApproval,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}
