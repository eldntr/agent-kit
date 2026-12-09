import React from 'react';
import AuthModal from '../auth/AuthModal';
import AutomationsModal from '../automations/AutomationsModal';
import MCPHubModal from '../mcp/MCPHubModal';
import SettingsModal from '../settings/SettingsModal';
import SkillHubModal from '../skills/SkillHubModal';
import { useWorkspace } from './WorkspaceContext';

export default function WorkspaceModals() {
  const ws = useWorkspace();
  const { modal, closeModal } = ws;

  if (modal.type === 'mcp') {
    return (
      <MCPHubModal
        isOpen
        onClose={closeModal}
        activeMcpNames={ws.activeMcpNames}
        onToggleMcpActive={ws.toggleMcpActive}
        customMcps={ws.customMcps}
        onSaveCustomMcp={ws.saveCustomMcp}
        onDeleteCustomMcp={ws.deleteCustomMcp}
      />
    );
  }
  if (modal.type === 'skills') {
    return (
      <SkillHubModal
        isOpen
        onClose={() => {
          closeModal();
          void ws.refreshSkillsList();
        }}
        activeUserId={ws.activeUserId}
        activeSkillNames={ws.activeSkillNames}
        onToggleSkillActive={ws.toggleSkillActive}
      />
    );
  }
  if (modal.type === 'settings') {
    return (
      <SettingsModal
        isOpen
        onClose={closeModal}
        onOpenMCP={() => ws.openModal('mcp')}
        mcpData={ws.mcpData}
        activeUserId={ws.activeUserId}
        settings={ws.userSettings}
        availableModels={ws.availableModels}
        onRefreshModels={() => ws.refreshModelsList()}
        onSaveSettings={ws.setUserSettings}
      />
    );
  }
  if (modal.type === 'auth') {
    return (
      <AuthModal
        key={modal.mode}
        isOpen
        onClose={closeModal}
        initialMode={modal.mode}
        onAuthSuccess={ws.handleAuthSuccess}
      />
    );
  }
  if (modal.type === 'automations') {
    return (
      <AutomationsModal
        isOpen
        onClose={() => {
          closeModal();
          void ws.refreshAutomationsCount();
        }}
        activeUserId={ws.activeUserId}
        availableModels={ws.availableModels}
        defaultModel={ws.defaultChatModel}
        onRefreshModels={() => ws.refreshModelsList()}
        onSelectSession={ws.handleSelectSessionSafe}
        onRefreshSessions={() => ws.fetchDbSessions()}
      />
    );
  }
  return null;
}
