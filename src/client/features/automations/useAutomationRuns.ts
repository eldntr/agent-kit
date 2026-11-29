import { useState, useCallback } from 'react';
import { automationsApi } from '../../api';
import type { AutomationRunItem } from '../../../shared';

export function useAutomationRuns(automationId: string) {
  const [runsOpen, setRunsOpen] = useState(false);
  const [runsLoading, setRunsLoading] = useState(false);
  const [runsError, setRunsError] = useState('');
  const [runs, setRuns] = useState<AutomationRunItem[]>([]);

  const toggleRuns = useCallback(async () => {
    const nextOpen = !runsOpen;
    setRunsOpen(nextOpen);
    if (!nextOpen) return;

    setRunsLoading(true);
    setRunsError('');
    try {
      const res = await automationsApi.listAutomationRuns(automationId, 10);
      setRuns(res.runs || []);
    } catch (err) {
      setRunsError(
        err instanceof Error ? err.message : 'Failed to load run history.'
      );
    } finally {
      setRunsLoading(false);
    }
  }, [automationId, runsOpen]);

  return {
    runsOpen,
    runsLoading,
    runsError,
    runs,
    toggleRuns,
  };
}
