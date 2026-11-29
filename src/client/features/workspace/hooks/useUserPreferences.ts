import { useCallback } from 'react';
import { useAppBranding } from '../../../context/AppBrandingContext';
import { useLocalStorage } from '../../../hooks/useBrowserHooks';
import { buildStorageKey } from '../../../../shared';
import type { CustomMcpServer, McpServerBase } from '../../../../shared';
import { DEFAULT_USER_SETTINGS, type UserSettings } from '../../../../shared';

export function useUserPreferences(
  activeUserId: string,
  defaultMcpNames: string[] = [],
  defaultSkillNames: string[] = []
) {
  const { storagePrefix } = useAppBranding();
  const customMcpsKey = buildStorageKey(storagePrefix, 'custom_mcps');
  const activeMcpsKey = buildStorageKey(storagePrefix, 'active_mcp_names');
  const activeSkillsKey = buildStorageKey(
    storagePrefix,
    `active_skills_${activeUserId}`
  );
  const settingsKey = buildStorageKey(storagePrefix, `settings_${activeUserId}`);

  const [customMcps, setCustomMcps] = useLocalStorage<CustomMcpServer[]>(
    customMcpsKey,
    []
  );

  const [storedActiveMcps, setStoredActiveMcps] = useLocalStorage<
    string[] | null
  >(activeMcpsKey, null);

  const [storedActiveSkills, setStoredActiveSkills] = useLocalStorage<
    string[] | null
  >(activeSkillsKey, null);

  const [storedSettings, setUserSettings] = useLocalStorage<UserSettings>(
    settingsKey,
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

  const activeMcpNames = storedActiveMcps ?? defaultMcpNames;
  const activeSkillNames = storedActiveSkills ?? defaultSkillNames;

  const toggleSkillActive = useCallback(
    (skillName: string) => {
      setStoredActiveSkills((prev) => {
        const base = prev ?? defaultSkillNames;
        return base.includes(skillName)
          ? base.filter((s) => s !== skillName)
          : [...base, skillName];
      });
    },
    [setStoredActiveSkills, defaultSkillNames]
  );

  const saveCustomMcp = useCallback(
    (newMcp: CustomMcpServer) => {
      setCustomMcps((prev) => {
        const idx = prev.findIndex((m) => m.name === newMcp.name);
        if (idx !== -1) {
          const copy = [...prev];
          copy[idx] = newMcp;
          return copy;
        }
        return [...prev, newMcp];
      });
      setStoredActiveMcps((prev) => {
        const base = prev ?? defaultMcpNames;
        return base.includes(newMcp.name) ? base : [...base, newMcp.name];
      });
    },
    [setCustomMcps, setStoredActiveMcps, defaultMcpNames]
  );

  const deleteCustomMcp = useCallback(
    (name: string) => {
      setCustomMcps((prev) => prev.filter((m) => m.name !== name));
      setStoredActiveMcps((prev) => {
        const base = prev ?? defaultMcpNames;
        return base.filter((n) => n !== name);
      });
    },
    [setCustomMcps, setStoredActiveMcps, defaultMcpNames]
  );

  const toggleMcpActive = useCallback(
    (mcp: McpServerBase) => {
      setStoredActiveMcps((prev) => {
        const base = prev ?? defaultMcpNames;
        return base.includes(mcp.name)
          ? base.filter((n) => n !== mcp.name)
          : [...base, mcp.name];
      });
    },
    [setStoredActiveMcps, defaultMcpNames]
  );

  return {
    customMcps,
    activeMcpNames,
    activeSkillNames,
    userSettings,
    setUserSettings,
    toggleSkillActive,
    saveCustomMcp,
    deleteCustomMcp,
    toggleMcpActive,
  };
}
