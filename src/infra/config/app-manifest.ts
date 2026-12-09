import { clearBrandingManifestCache } from './branding-loader';
import { clearToolsManifestCache } from './tools-loader';
import { clearManifestWarnings } from './yaml-utils';

export { getConfigDir, type ManifestEnv } from './yaml-utils';
export {
  type AppManifest,
  type AppRuntimeDefaults,
  DEFAULT_APP_RUNTIME_DEFAULTS,
  getAppBranding,
  loadAppBranding,
  loadAppManifest,
  type ManifestApprovalMode,
  type ManifestLlmProvider,
} from './branding-loader';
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
} from './tools-loader';

/**
 * Clears cached YAML manifest state (intended for tests).
 */
export function clearAppManifestCache(): void {
  clearBrandingManifestCache();
  clearToolsManifestCache();
  clearManifestWarnings();
}
