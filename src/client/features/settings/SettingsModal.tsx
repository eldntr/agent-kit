import React from 'react';
import { Cpu, KeyRound, Save, Server, Sliders, Sparkles } from 'lucide-react';
import type {
  McpToolsStatusResponse,
  ModelCatalogItem,
  UserSettings,
} from '../../../shared';
import { AlertBanner, Button, Modal, Tabs, type TabOption } from '../../ui';
import AccessAndMemoryTab from './AccessAndMemoryTab';
import {
  McpEcosystemTab,
  ModelSettingsTab,
  PromptSettingsTab,
} from './SettingsTabs';
import { type SettingsTab, useSettingsForm } from './useSettingsForm';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  mcpData: McpToolsStatusResponse;
  onOpenMCP: () => void;
  activeUserId?: string;
  settings: UserSettings;
  availableModels?: ModelCatalogItem[];
  onRefreshModels?: () => void;
  onSaveSettings: (next: UserSettings) => void;
}

const SETTINGS_TABS: ReadonlyArray<TabOption<SettingsTab>> = [
  { id: 'model', label: 'Model & HITL', icon: <Cpu size={13} /> },
  { id: 'prompt', label: 'Prompts & Rules', icon: <Sparkles size={13} /> },
  { id: 'access', label: 'Access & Memory', icon: <KeyRound size={13} /> },
  { id: 'mcp', label: 'Ecosystem', icon: <Server size={13} /> },
];

export default function SettingsModal({
  isOpen,
  onClose,
  mcpData,
  onOpenMCP,
  activeUserId = 'default',
  settings,
  availableModels = [],
  onRefreshModels,
  onSaveSettings,
}: SettingsModalProps) {
  const form = useSettingsForm({
    isOpen,
    activeUserId,
    settings,
    onSaveSettings,
    onClose,
  });

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Agent Settings"
      subtitle={`Workspace: @${activeUserId}`}
      icon={<Sliders size={16} />}
      size="md"
      subHeader={
        <Tabs
          items={SETTINGS_TABS}
          activeId={form.activeTab}
          onChange={form.setActiveTab}
        />
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={form.handleSaveAll}>
            <Save size={13} /> Save Settings
          </Button>
        </>
      }
    >
      {form.statusBanner && (
        <AlertBanner
          variant={form.statusBanner.variant}
          message={form.statusBanner.message}
        />
      )}

      {form.activeTab === 'model' && (
        <ModelSettingsTab
          modelId={form.modelId}
          availableModels={availableModels}
          temperature={form.temperature}
          approvalMode={form.approvalMode}
          fallbackModelsText={form.fallbackModelsText}
          activeUserId={activeUserId}
          onModelChange={form.setModelId}
          onRefreshModels={onRefreshModels}
          onTemperatureChange={form.setTemperature}
          onApprovalModeChange={form.setApprovalMode}
          onFallbackModelsTextChange={form.setFallbackModelsText}
        />
      )}

      {form.activeTab === 'prompt' && (
        <PromptSettingsTab
          systemPrompt={form.systemPrompt}
          customRules={form.customRules}
          isLoadingPrompt={form.isLoadingPrompt}
          canReset={form.canResetPrompt}
          onSystemPromptChange={form.handleSystemPromptChange}
          onCustomRulesChange={form.setCustomRules}
          onResetPrompt={form.handleResetPrompt}
          onSavePromptToDb={form.handleSavePromptToDb}
        />
      )}

      {form.activeTab === 'access' && (
        <AccessAndMemoryTab activeUserId={activeUserId} />
      )}

      {form.activeTab === 'mcp' && (
        <McpEcosystemTab
          servers={mcpData?.servers || {}}
          onOpenMcpHub={() => {
            onClose();
            onOpenMCP();
          }}
        />
      )}
    </Modal>
  );
}
