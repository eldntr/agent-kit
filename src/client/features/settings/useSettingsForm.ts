import { useState, useEffect, useRef, useCallback } from 'react';
import { promptsApi } from '../../api';
import type { ApprovalMode, UserSettings } from '../../../shared';
import { DEFAULT_MODEL_ID } from '../models/models';

export type SettingsTab = 'model' | 'prompt' | 'access' | 'mcp';

interface UseSettingsFormOptions {
  isOpen: boolean;
  activeUserId: string;
  settings: UserSettings;
  onSaveSettings: (next: UserSettings) => void;
  onClose: () => void;
}

export function useSettingsForm({
  isOpen,
  activeUserId,
  settings,
  onSaveSettings,
  onClose,
}: UseSettingsFormOptions) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('model');
  const [modelId, setModelId] = useState(settings.model || DEFAULT_MODEL_ID);
  const [temperature, setTemperature] = useState(
    typeof settings.temperature === 'number' ? settings.temperature : 0.3
  );
  const [approvalMode, setApprovalMode] = useState<ApprovalMode>(
    settings.approval_mode || 'side_effects'
  );
  const [fallbackModelsText, setFallbackModelsText] = useState(
    Array.isArray(settings.fallback_models)
      ? settings.fallback_models.join(', ')
      : ''
  );
  const [systemPrompt, setSystemPrompt] = useState(settings.system_prompt || '');
  const [defaultPrompt, setDefaultPrompt] = useState('');
  const [customRules, setCustomRules] = useState(settings.custom_rules || '');
  const [isLoadingPrompt, setIsLoadingPrompt] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{
    variant: 'success' | 'error';
    message: string;
  } | null>(null);

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasUserPromptRef = useRef(Boolean(settings.system_prompt));

  useEffect(() => {
    if (!isOpen) return;
    setModelId(settings.model || DEFAULT_MODEL_ID);
    setTemperature(
      typeof settings.temperature === 'number' ? settings.temperature : 0.3
    );
    setApprovalMode(settings.approval_mode || 'side_effects');
    setFallbackModelsText(
      Array.isArray(settings.fallback_models)
        ? settings.fallback_models.join(', ')
        : ''
    );
    setCustomRules(settings.custom_rules || '');
    if (settings.system_prompt) {
      hasUserPromptRef.current = true;
      setSystemPrompt(settings.system_prompt);
    }
  }, [isOpen, activeUserId, settings]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    setIsLoadingPrompt(true);

    promptsApi
      .getPrompt('system_prompt', controller.signal)
      .then((res) => {
        if (res?.content) {
          setDefaultPrompt(res.content);
          if (!hasUserPromptRef.current) {
            setSystemPrompt(res.content);
          }
        }
      })
      .catch((err) => {
        if ((err as Error)?.name !== 'AbortError') {
          console.warn('Could not load base prompt:', err);
        }
      })
      .finally(() => setIsLoadingPrompt(false));

    return () => controller.abort();
  }, [isOpen]);

  const handleSystemPromptChange = useCallback((val: string) => {
    hasUserPromptRef.current = Boolean(val);
    setSystemPrompt(val);
  }, []);

  const handleResetPrompt = useCallback(() => {
    if (defaultPrompt) setSystemPrompt(defaultPrompt);
  }, [defaultPrompt]);

  const handleSaveAll = useCallback(() => {
    setStatusBanner(null);
    const parsedFallbacks = fallbackModelsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    onSaveSettings({
      model: modelId.trim() || DEFAULT_MODEL_ID,
      fallback_models: parsedFallbacks,
      temperature: Number(temperature),
      system_prompt: systemPrompt.trim(),
      custom_rules: customRules.trim(),
      approval_mode: approvalMode,
    });

    setStatusBanner({
      variant: 'success',
      message: 'Settings saved.',
    });

    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setStatusBanner(null);
      onClose();
    }, 450);
  }, [
    fallbackModelsText,
    modelId,
    temperature,
    systemPrompt,
    customRules,
    approvalMode,
    onSaveSettings,
    onClose,
  ]);

  const handleSavePromptToDb = useCallback(async () => {
    if (!systemPrompt.trim()) return;
    setStatusBanner(null);
    try {
      await promptsApi.savePrompt('system_prompt', systemPrompt);
      setDefaultPrompt(systemPrompt);
      setStatusBanner({
        variant: 'success',
        message: 'Base system prompt saved to MongoDB.',
      });
    } catch (err) {
      setStatusBanner({
        variant: 'error',
        message:
          err instanceof Error
            ? `Failed to save prompt: ${err.message}`
            : 'Failed to save prompt to MongoDB.',
      });
    }
  }, [systemPrompt]);

  return {
    activeTab,
    setActiveTab,
    modelId,
    setModelId,
    temperature,
    setTemperature,
    approvalMode,
    setApprovalMode,
    fallbackModelsText,
    setFallbackModelsText,
    systemPrompt,
    handleSystemPromptChange,
    handleResetPrompt,
    canResetPrompt: Boolean(defaultPrompt),
    customRules,
    setCustomRules,
    isLoadingPrompt,
    statusBanner,
    handleSaveAll,
    handleSavePromptToDb,
  };
}
