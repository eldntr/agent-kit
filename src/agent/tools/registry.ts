import type { ToolProviderFn } from './types';

declare global {
  // eslint-disable-next-line no-var
  var _agentKitCustomToolProviders: Map<string, ToolProviderFn> | undefined;
}

function getProviderMap(): Map<string, ToolProviderFn> {
  if (!global._agentKitCustomToolProviders) {
    global._agentKitCustomToolProviders = new Map<string, ToolProviderFn>();
  }
  return global._agentKitCustomToolProviders;
}

/**
 * Registers a custom runtime tool provider to inject domain-specific native tools
 * alongside YAML-declared HTTP tools and core built-in tools.
 */
export function registerToolProvider(name: string, provider: ToolProviderFn): void {
  const clean = name.trim();
  if (!clean) {
    throw new Error('Tool provider name cannot be empty.');
  }
  getProviderMap().set(clean, provider);
}

/**
 * Removes a previously registered custom tool provider.
 */
export function unregisterToolProvider(name: string): void {
  getProviderMap().delete(name.trim());
}

/**
 * Returns all currently registered custom tool providers in registration order.
 */
export function getCustomToolProviders(): ToolProviderFn[] {
  return [...getProviderMap().values()];
}
