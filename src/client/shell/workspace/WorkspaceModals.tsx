import React from 'react';
import type { CustomMcpServer, McpServerBase, McpToolsStatusResponse } from '../../../shared';
import type { ModelCatalogItem } from '../../../shared';
import type { UserProfile, UserSettings } from '../../../shared';
import MCPHubModal from '../../features/mcp/MCPHubModal';
import SkillHubModal from '../../features/skills/SkillHubModal';
import SettingsModal from '../../features/settings/SettingsModal';
import AuthModal, { type AuthMode } from '../../features/auth/AuthModal';
import AutomationsModal from '../../features/automations/AutomationsModal';

export type ActiveModal =
  | { type: 'none' }
  | { type: 'mcp' }
  | { type: 'skills' }
  | { type: 'settings' }
  | { type: 'automations' }
  | { type: 'auth'; mode: AuthMode };

interface WorkspaceModalsProps {
  modal: ActiveModal;
  activeUserId: string;
  mcpData: McpToolsStatusResponse;
  availableModels: ModelCatalogItem[];
  defaultModel: string;
  customMcps: CustomMcpServer[];
  activeMcpNames: string[];
  activeSkillNames: string[];
  userSettings: UserSettings;
  onClose: () => void;
  onOpenMcpModal: () => void;
  onToggleMcpActive: (mcp: McpServerBase) => void;
  onSaveCustomMcp: (mcp: CustomMcpServer) => void;
  onDeleteCustomMcp: (name: string) => void;
  onToggleSkillActive: (skillName: string) => void;
  onSaveSettings: (next: UserSettings) => void;
  onAuthSuccess: (user: UserProfile) => void;
  onSelectSession: (id: string) => void;
  onRefreshSkills: () => void;
  onRefreshModels: () => void;
  onRefreshAutomationsCount: () => void;
  onRefreshSessions: () => void;
}

export default function WorkspaceModals({
  modal,
  activeUserId,
  mcpData,
  availableModels,
  defaultModel,
  customMcps,
  activeMcpNames,
  activeSkillNames,
  userSettings,
  onClose,
  onOpenMcpModal,
  onToggleMcpActive,
  onSaveCustomMcp,
  onDeleteCustomMcp,
  onToggleSkillActive,
  onSaveSettings,
  onAuthSuccess,
  onSelectSession,
  onRefreshSkills,
  onRefreshModels,
  onRefreshAutomationsCount,
  onRefreshSessions,
}: WorkspaceModalsProps) {
  if (modal.type === 'mcp') {
    return (
      <MCPHubModal
        isOpen
        onClose={onClose}
        activeMcpNames={activeMcpNames}
        onToggleMcpActive={onToggleMcpActive}
        customMcps={customMcps}
        onSaveCustomMcp={onSaveCustomMcp}
        onDeleteCustomMcp={onDeleteCustomMcp}
      />
    );
  }

  if (modal.type === 'skills') {
    return (
      <SkillHubModal
        isOpen
        onClose={() => {
          onClose();
          onRefreshSkills();
        }}
        activeUserId={activeUserId}
        activeSkillNames={activeSkillNames}
        onToggleSkillActive={onToggleSkillActive}
      />
    );
  }

  if (modal.type === 'settings') {
    return (
      <SettingsModal
        isOpen
        onClose={onClose}
        onOpenMCP={onOpenMcpModal}
        mcpData={mcpData}
        activeUserId={activeUserId}
        settings={userSettings}
        availableModels={availableModels}
        onRefreshModels={onRefreshModels}
        onSaveSettings={onSaveSettings}
      />
    );
  }

  if (modal.type === 'auth') {
    return (
      <AuthModal
        key={modal.mode}
        isOpen
        onClose={onClose}
        initialMode={modal.mode}
        onAuthSuccess={onAuthSuccess}
      />
    );
  }

  if (modal.type === 'automations') {
    return (
      <AutomationsModal
        isOpen
        onClose={() => {
          onClose();
          onRefreshAutomationsCount();
        }}
        activeUserId={activeUserId}
        availableModels={availableModels}
        defaultModel={defaultModel}
        onRefreshModels={onRefreshModels}
        onSelectSession={onSelectSession}
        onRefreshSessions={onRefreshSessions}
      />
    );
  }

  return null;
}
