export interface AppBrandingConfig {
  readonly id: string;
  readonly name: string;
  readonly badge: string;
  readonly url: string;
  readonly title: string;
  readonly subtitle: string;
  readonly description: string;
  readonly openrouterTitle: string;
  readonly mcpClientName: string;
  readonly serviceName: string;
  readonly sandboxLabel: string;
  readonly chartAlt: string;
  readonly storagePrefix: string;
  readonly suggestedPrompts: ReadonlyArray<string>;
}

export const DEFAULT_APP_BRANDING: AppBrandingConfig = {
  id: 'decision-agent',
  name: 'Decision Agent',
  badge: 'AGENT',
  url: 'http://localhost:3000',
  title: 'Decision Agent',
  subtitle:
    'Domain-agnostic AI decision agent with MCP tools, SOP skills, and isolated Python execution.',
  description:
    'Domain-agnostic AI decision agent with MCP Tooling, Skill Studio, Session Memory, and Isolated Python Sandbox.',
  openrouterTitle: 'Decision Agent',
  mcpClientName: 'decision-agent',
  serviceName: 'decision-agent',
  sandboxLabel: 'Python Sandbox',
  chartAlt: 'Analysis Chart',
  storagePrefix: 'decision_agent',
  suggestedPrompts: [
    'Summarize the available tools and skills in this workspace.',
    'Analyze a dataset or CSV file in Python and visualize key trends.',
    'Break down a complex decision with pros, cons, and risk checks.',
    'Draft a step-by-step execution plan for my next task.',
  ],
};

/**
 * Normalizes a prefix into a clean lowercase underscore identifier for browser storage keys.
 */
export function normalizeStoragePrefix(raw: string): string {
  const normalized = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return normalized || 'decision_agent';
}

/**
 * Builds a scoped localStorage key from an application storage prefix and suffix.
 */
export function buildStorageKey(prefix: string, suffix: string): string {
  return `${normalizeStoragePrefix(prefix)}_${suffix}`;
}
