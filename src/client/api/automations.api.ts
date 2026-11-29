import type {
  AutomationItem,
  AutomationRunItem,
  AutomationTriggerResult,
} from '../../shared';
import { requestJson } from './http';

export const automationsApi = {
  listAutomations: (signal?: AbortSignal) =>
    requestJson<{ success: boolean; automations: AutomationItem[]; count: number }>(
      '/automations',
      { signal }
    ),

  createAutomation: (payload: Partial<AutomationItem>) =>
    requestJson<{ success: boolean; automation: AutomationItem }>(
      '/automations',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  updateAutomation: (id: string, payload: Partial<AutomationItem>) =>
    requestJson<{ success: boolean; automation: AutomationItem }>(
      `/automations/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),

  deleteAutomation: (id: string) =>
    requestJson<{ success: boolean; message?: string }>(
      `/automations/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
      }
    ),

  triggerAutomation: (
    id: string,
    payload: { prompt: string; trigger_source?: 'manual' | 'webhook' }
  ) =>
    requestJson<AutomationTriggerResult>(
      `/automations/${encodeURIComponent(id)}/trigger`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  listAutomationRuns: (id: string, limit = 20, signal?: AbortSignal) =>
    requestJson<{
      success: boolean;
      runs: AutomationRunItem[];
      count: number;
    }>(
      `/automations/${encodeURIComponent(id)}/runs?limit=${encodeURIComponent(String(limit))}`,
      { signal }
    ),
};
