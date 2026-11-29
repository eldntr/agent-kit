import { useState, useEffect, useCallback } from 'react';
import { automationsApi } from '../../api';
import type {
  AutomationFormValues,
  AutomationItem,
  AutomationTriggerResult,
} from '../../../shared';

const DEFAULT_CREATE_VALUES: AutomationFormValues = {
  name: '',
  slug: '',
  description: '',
  custom_rules: '',
  system_prompt: '',
  allowed_tools: [],
  active_skills: [],
  model: '',
  temperature: 0.2,
  output_mode: 'json',
  require_approval: false,
  schedule_cron: '',
  schedule_prompt: '',
};

export function useAutomations({
  isOpen,
  activeUserId,
  onRefreshSessions,
}: {
  isOpen: boolean;
  activeUserId: string;
  onRefreshSessions?: () => void;
}) {
  const [automations, setAutomations] = useState<AutomationItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [view, setView] = useState<'list' | 'form'>('list');
  const [editingAuto, setEditingAuto] = useState<AutomationItem | null>(null);
  const [formValues, setFormValues] = useState<AutomationFormValues>(
    DEFAULT_CREATE_VALUES
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [testingId, setTestingId] = useState<string | null>(null);
  const [testPrompt, setTestPrompt] = useState(
    'Run diagnostics and summarize current status.'
  );
  const [testResult, setTestResult] = useState<AutomationTriggerResult | null>(
    null
  );
  const [pendingDelete, setPendingDelete] = useState<AutomationItem | null>(
    null
  );

  const fetchAutomations = useCallback(async (signal?: AbortSignal) => {
    setIsLoading(true);
    try {
      const res = await automationsApi.listAutomations(signal);
      if (res?.automations) {
        setAutomations(res.automations);
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        console.warn('Failed to fetch automations:', err);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    fetchAutomations(controller.signal);
    return () => controller.abort();
  }, [isOpen, activeUserId, fetchAutomations]);

  const openCreate = () => {
    setEditingAuto(null);
    setFormValues(DEFAULT_CREATE_VALUES);
    setErrorMsg('');
    setView('form');
  };

  const openEdit = (auto: AutomationItem) => {
    setEditingAuto(auto);
    setFormValues({
      name: auto.name || '',
      slug: auto.slug || '',
      description: auto.description || '',
      custom_rules: auto.custom_rules || '',
      system_prompt: auto.system_prompt || '',
      allowed_tools: auto.allowed_tools || [],
      active_skills: auto.active_skills || [],
      model: auto.model || '',
      temperature: typeof auto.temperature === 'number' ? auto.temperature : 0.2,
      output_mode: auto.output_mode || 'json',
      require_approval: auto.require_approval === true,
      schedule_cron: auto.schedule_cron || '',
      schedule_prompt: auto.schedule_prompt || '',
    });
    setErrorMsg('');
    setView('form');
  };

  const saveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formValues.name.trim()) return;
    setErrorMsg('');
    setIsSubmitting(true);

    try {
      const payload = {
        name: formValues.name.trim(),
        slug:
          formValues.slug.trim() ||
          formValues.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        description: formValues.description.trim(),
        custom_rules: formValues.custom_rules.trim() || undefined,
        system_prompt: formValues.system_prompt.trim() || undefined,
        allowed_tools: formValues.allowed_tools,
        active_skills: formValues.active_skills,
        model: formValues.model.trim(),
        temperature: Number.isFinite(formValues.temperature)
          ? formValues.temperature
          : 0.2,
        output_mode: formValues.output_mode,
        require_approval: Boolean(formValues.require_approval),
        schedule_cron: formValues.schedule_cron.trim(),
        schedule_prompt: formValues.schedule_prompt.trim(),
      };

      if (editingAuto) {
        await automationsApi.updateAutomation(editingAuto.id, payload);
      } else {
        await automationsApi.createAutomation(payload);
      }

      await fetchAutomations();
      setView('list');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to save automation.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    const target = pendingDelete;
    setPendingDelete(null);
    setErrorMsg('');
    try {
      await automationsApi.deleteAutomation(target.id);
      await fetchAutomations();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to delete automation.'
      );
    }
  };

  const runTest = async (auto: AutomationItem) => {
    setTestingId(auto.id);
    setTestResult(null);
    try {
      const res = await automationsApi.triggerAutomation(auto.slug || auto.id, {
        prompt: testPrompt,
        trigger_source: 'manual',
      });
      setTestResult(res);
      await fetchAutomations();
      onRefreshSessions?.();
    } catch (err) {
      setTestResult({
        error:
          err instanceof Error ? err.message : 'Failed to trigger automation',
      });
    } finally {
      setTestingId(null);
    }
  };

  return {
    automations,
    isLoading,
    view,
    setView,
    editingAuto,
    formValues,
    setFormValues,
    isSubmitting,
    errorMsg,
    testingId,
    testPrompt,
    setTestPrompt,
    testResult,
    pendingDelete,
    setPendingDelete,
    openCreate,
    openEdit,
    saveForm,
    confirmDelete,
    runTest,
  };
}
