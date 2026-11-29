export interface UserProfile {
  id: string;
  username: string;
  name: string;
  email?: string;
  created_at?: string;
  updated_at?: string;
  last_login_at?: string;
}

export type ApprovalMode = 'off' | 'side_effects' | 'all';

export interface ApiKeyItem {
  id: string;
  user_id: string;
  name: string;
  prefix: string;
  last_used_at: string | null;
  created_at: string;
}

export interface UserMemoryItem {
  id: string;
  user_id: string;
  content: string;
  category: string;
  tags: string[];
  created_at: string;
  updated_at: string;
}

export interface UserSettings {
  model: string;
  fallback_models: string[];
  temperature: number;
  system_prompt: string;
  custom_rules: string;
  approval_mode: ApprovalMode;
}

export const DEFAULT_USER_SETTINGS: UserSettings = {
  model: 'deepseek/deepseek-chat',
  fallback_models: [],
  temperature: 0.3,
  system_prompt: '',
  custom_rules: '',
  approval_mode: 'side_effects',
};
