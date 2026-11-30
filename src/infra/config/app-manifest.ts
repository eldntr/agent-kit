import { clearBrandingManifestCache } from './manifest/branding-loader';
import { clearToolsManifestCache } from './manifest/tools-loader';
import { clearManifestWarnings } from './manifest/yaml-utils';

export { getConfigDir, type ManifestEnv } from './manifest/yaml-utils';
export {
  type AppManifest,
  type AppRuntimeDefaults,
  DEFAULT_APP_RUNTIME_DEFAULTS,
  getAppBranding,
  loadAppBranding,
  loadAppManifest,
  type ManifestApprovalMode,
} from './manifest/branding-loader';
export {
  applyToolOverrides,
  type BuiltInToolOverride,
  type BuiltInToolParamOverride,
  type BuiltInToolsConfig,
  type DeclarativeHttpMethod,
  type DeclarativeHttpToolSpec,
  getBuiltInToolsConfig,
  loadBuiltInToolsConfig,
  type ToolParamType,
} from './manifest/tools-loader';

/**
 * Clears cached YAML manifest state (intended for tests).
 */
export function clearAppManifestCache(): void {
  clearBrandingManifestCache();
  clearToolsManifestCache();
  clearManifestWarnings();
}
