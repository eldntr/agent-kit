import React, { useEffect, useRef, useState } from 'react';
import { Cpu, KeyRound, Save, Server, Sliders, Sparkles } from 'lucide-react';
import type {
  ApprovalMode,
  McpToolsStatusResponse,
  ModelCatalogItem,
  UserSettings,
} from '../../shared';
import { promptsApi } from '../api';
import { AlertBanner, Button, Modal, Tabs, type TabOption } from '../ui';
import { DEFAULT_MODEL_ID } from '../models/models';
import {
  AccessAndMemoryTab,
  McpEcosystemTab,
  ModelSettingsTab,
  PromptSettingsTab,
} from './SettingsTabs';

type SettingsTab = 'model' | 'prompt' | 'access' | 'mcp';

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
}: {
  isOpen: boolean;
  onClose: () => void;
  mcpData: McpToolsStatusResponse;
  onOpenMCP: () => void;
  activeUserId?: string;
  settings: UserSettings;
  availableModels?: ModelCatalogItem[];
  onRefreshModels?: () => void;
  onSaveSettings: (next: UserSettings) => void;
}) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('model');
  const [modelId, setModelId] = useState(settings.model || DEFAULT_MODEL_ID);
  const [temperature, setTemperature] = useState(
    typeof settings.temperature === 'number' ? settings.temperature : 0.3
  );
  const [approvalMode, setApprovalMode] = useState<ApprovalMode>(
    settings.approval_mode || 'side_effects'
  );
  const [fallbackModelsText, setFallbackModelsText] = useState(
    Array.isArray(settings.fallback_models) ? settings.fallback_models.join(', ') : ''
  );
  const [systemPrompt, setSystemPrompt] = useState(settings.system_prompt || '');
  const [defaultPrompt, setDefaultPrompt] = useState('');
  const [customRules, setCustomRules] = useState(settings.custom_rules || '');
  const [isLoadingPrompt, setIsLoadingPrompt] = useState(false);
  const [banner, setBanner] = useState<{ variant: 'success' | 'error'; message: string } | null>(
    null
  );
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasUserPromptRef = useRef(Boolean(settings.system_prompt));

  useEffect(() => {
    if (!isOpen) return;
    setModelId(settings.model || DEFAULT_MODEL_ID);
    setTemperature(typeof settings.temperature === 'number' ? settings.temperature : 0.3);
    setApprovalMode(settings.approval_mode || 'side_effects');
    setFallbackModelsText(
      Array.isArray(settings.fallback_models) ? settings.fallback_models.join(', ') : ''
    );
    setCustomRules(settings.custom_rules || '');
    if (settings.system_prompt) {
      hasUserPromptRef.current = true;
      setSystemPrompt(settings.system_prompt);
    }
  }, [isOpen, activeUserId, settings]);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    []
  );

  useEffect(() => {
    if (!isOpen) return;
    const ctrl = new AbortController();
    setIsLoadingPrompt(true);
    promptsApi
      .getPrompt('system_prompt', ctrl.signal)
      .then((res) => {
        if (res?.content) {
          setDefaultPrompt(res.content);
          if (!hasUserPromptRef.current) setSystemPrompt(res.content);
        }
      })
      .catch(() => {})
      .finally(() => setIsLoadingPrompt(false));
    return () => ctrl.abort();
  }, [isOpen]);

  const handleSaveAll = () => {
    setBanner(null);
    onSaveSettings({
      model: modelId.trim() || DEFAULT_MODEL_ID,
      fallback_models: fallbackModelsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      temperature: Number(temperature),
      system_prompt: systemPrompt.trim(),
      custom_rules: customRules.trim(),
      approval_mode: approvalMode,
    });
    setBanner({ variant: 'success', message: 'Settings saved.' });
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setBanner(null);
      onClose();
    }, 450);
  };

  const handleSavePromptToDb = async () => {
    if (!systemPrompt.trim()) return;
    setBanner(null);
    try {
      await promptsApi.savePrompt('system_prompt', systemPrompt);
      setDefaultPrompt(systemPrompt);
      setBanner({ variant: 'success', message: 'Base system prompt saved to MongoDB.' });
    } catch (err) {
      setBanner({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to save prompt to MongoDB.',
      });
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Agent Settings"
      subtitle={`Workspace: @${activeUserId}`}
      icon={<Sliders size={16} />}
      size="md"
      subHeader={<Tabs items={SETTINGS_TABS} activeId={activeTab} onChange={setActiveTab} />}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSaveAll}>
            <Save size={13} /> Save Settings
          </Button>
        </>
      }
    >
      {banner && <AlertBanner variant={banner.variant} message={banner.message} />}

      {activeTab === 'model' && (
        <ModelSettingsTab
          modelId={modelId}
          availableModels={availableModels}
          temperature={temperature}
          approvalMode={approvalMode}
          fallbackModelsText={fallbackModelsText}
          activeUserId={activeUserId}
          onModelChange={setModelId}
          onRefreshModels={onRefreshModels}
          onTemperatureChange={setTemperature}
          onApprovalModeChange={setApprovalMode}
          onFallbackModelsTextChange={setFallbackModelsText}
        />
      )}

      {activeTab === 'prompt' && (
        <PromptSettingsTab
          systemPrompt={systemPrompt}
          customRules={customRules}
          isLoadingPrompt={isLoadingPrompt}
          canReset={Boolean(defaultPrompt)}
          onSystemPromptChange={(val) => {
            hasUserPromptRef.current = Boolean(val);
            setSystemPrompt(val);
          }}
          onCustomRulesChange={setCustomRules}
          onResetPrompt={() => defaultPrompt && setSystemPrompt(defaultPrompt)}
          onSavePromptToDb={handleSavePromptToDb}
        />
      )}

      {activeTab === 'access' && <AccessAndMemoryTab activeUserId={activeUserId} />}

      {activeTab === 'mcp' && (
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
