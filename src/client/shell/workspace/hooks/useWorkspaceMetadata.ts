import { useState, useEffect, useCallback } from 'react';
import { automationsApi, mcpApi, modelsApi, skillsApi } from '../../../api';
import type { McpToolsStatusResponse } from '../../../../shared';
import type { ModelCatalogItem } from '../../../../shared';
import type { SkillItem } from '../../../../shared';
import { DEFAULT_MODEL_ID, FALLBACK_MODELS } from '../../../features/models/models';

const EMPTY_MCP_STATUS: McpToolsStatusResponse = {
  servers: {},
  tools: [],
  total_tools: 0,
};

export function useWorkspaceMetadata(
  activeUserId: string,
  userHydrated: boolean,
  fetchDbSessions: (signal?: AbortSignal) => Promise<void>
) {
  const [mcpData, setMcpData] = useState<McpToolsStatusResponse>(EMPTY_MCP_STATUS);
  const [availableSkills, setAvailableSkills] = useState<SkillItem[]>([]);
  const [availableModels, setAvailableModels] = useState<ModelCatalogItem[]>(FALLBACK_MODELS);
  const [serverDefaultModel, setServerDefaultModel] = useState(DEFAULT_MODEL_ID);
  const [automationsCount, setAutomationsCount] = useState(0);

  const refreshSkillsList = useCallback(async (signal?: AbortSignal) => {
    try {
      const data = await skillsApi.listSkills(signal);
      if (Array.isArray(data?.skills)) {
        setAvailableSkills(data.skills);
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        console.warn('Skills fetch error:', err);
      }
    }
  }, []);

  const refreshModelsList = useCallback(async (signal?: AbortSignal) => {
    try {
      const data = await modelsApi.listModels(signal);
      if (Array.isArray(data?.models) && data.models.length > 0) {
        setAvailableModels(data.models);
      }
      if (typeof data?.default_model === 'string' && data.default_model.trim()) {
        setServerDefaultModel(data.default_model.trim());
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        console.warn('Models fetch error:', err);
      }
    }
  }, []);

  const refreshAutomationsCount = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await automationsApi.listAutomations(signal);
      if (res?.automations) {
        setAutomationsCount(res.automations.filter((a) => a.is_active).length);
      }
    } catch {
      // ignore non-critical badge refresh errors
    }
  }, []);

  useEffect(() => {
    if (!userHydrated) return;
    const controller = new AbortController();

    mcpApi
      .getMcpToolsStatus(controller.signal)
      .then(setMcpData)
      .catch(() => {});
    refreshSkillsList(controller.signal);
    refreshModelsList(controller.signal);
    refreshAutomationsCount(controller.signal);
    fetchDbSessions(controller.signal);

    return () => controller.abort();
  }, [
    userHydrated,
    activeUserId,
    fetchDbSessions,
    refreshSkillsList,
    refreshModelsList,
    refreshAutomationsCount,
  ]);

  return {
    mcpData,
    availableSkills,
    availableModels,
    serverDefaultModel,
    automationsCount,
    refreshSkillsList,
    refreshModelsList,
    refreshAutomationsCount,
  };
}
