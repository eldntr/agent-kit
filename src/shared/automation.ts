import type { MessageUsage } from './chat';

export type AutomationOutputMode = 'json' | 'text' | 'full';

export interface AutomationItem {
  id: string;
  user_id: string;
  name: string;
  slug: string;
  description: string;
  system_prompt?: string;
  custom_rules?: string;
  allowed_tools: string[];
  active_skills: string[];
  model?: string;
  fallback_models?: string[];
  temperature?: number;
  output_mode: AutomationOutputMode;
  require_approval?: boolean;
  schedule_cron?: string;
  schedule_prompt?: string;
  plugins?: string[];
  is_active: boolean;
  execution_count: number;
  last_executed_at: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface AutomationFormValues {
  name: string;
  slug: string;
  description: string;
  custom_rules: string;
  system_prompt: string;
  allowed_tools: string[];
  active_skills: string[];
  model: string;
  temperature: number;
  output_mode: AutomationOutputMode;
  require_approval: boolean;
  schedule_cron: string;
  schedule_prompt: string;
}

export interface AutomationRunItem {
  id: string;
  automation_id: string;
  automation_slug: string;
  user_id: string;
  session_id: string;
  trigger_source: 'webhook' | 'manual' | 'cron';
  status: 'success' | 'skipped' | 'error';
  prompt_preview: string;
  decision?: string;
  output_preview?: string;
  usage?: MessageUsage;
  duration_ms: number;
  error?: string;
  created_at: string;
}

export interface AutomationTriggerResult {
  success?: boolean;
  automation?: string;
  session_id?: string;
  result?: unknown;
  error?: string;
}
