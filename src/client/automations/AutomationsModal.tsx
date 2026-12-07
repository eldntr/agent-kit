import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  Cpu,
  Edit2,
  ExternalLink,
  History,
  Play,
  Plus,
  Shield,
  Trash2,
  Zap,
} from 'lucide-react';
import type {
  AutomationFormValues,
  AutomationItem,
  AutomationRunItem,
  AutomationTriggerResult,
  ModelCatalogItem,
} from '../../shared';
import { automationsApi } from '../api';
import { useCopyToClipboard } from '../useBrowserHooks';
import {
  AlertBanner,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  FieldLabel,
  Input,
  Modal,
} from '../ui';
import { formatShortModelName } from '../models/models';
import AutomationForm from './AutomationForm';

const DEFAULT_CREATE: AutomationFormValues = {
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

const getTriggerUrl = (slug: string) =>
  `${typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000'}/api/v1/automations/${slug}/trigger`;

function AutomationCard({
  automation,
  activeUserId,
  isTesting,
  copiedKey,
  onCopy,
  onEdit,
  onDelete,
  onRunTest,
}: {
  automation: AutomationItem;
  activeUserId: string;
  isTesting: boolean;
  copiedKey: string | null;
  onCopy: (text: string, key: string) => void;
  onEdit: (automation: AutomationItem) => void;
  onDelete: (automation: AutomationItem) => void;
  onRunTest: (automation: AutomationItem) => void;
}) {
  const [runsOpen, setRunsOpen] = useState(false);
  const [runsLoading, setRunsLoading] = useState(false);
  const [runsError, setRunsError] = useState('');
  const [runs, setRuns] = useState<AutomationRunItem[]>([]);

  const url = getTriggerUrl(automation.slug);
  const curl = `curl -X POST "${url}" \\\n  -H "Content-Type: application/json" \\\n  -H "X-User-ID: ${activeUserId}" \\\n  -d '{"prompt": "Analyze the incoming event payload and summarize key findings."}'`;

  const toggleRuns = async () => {
    const next = !runsOpen;
    setRunsOpen(next);
    if (!next || runs.length > 0) return;
    setRunsLoading(true);
    setRunsError('');
    try {
      const res = await automationsApi.listAutomationRuns(automation.id, 15);
      setRuns(res.runs || []);
    } catch (err) {
      setRunsError(err instanceof Error ? err.message : 'Failed to load run history');
    } finally {
      setRunsLoading(false);
    }
  };

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h4 className="text-sm font-semibold text-zinc-100">{automation.name}</h4>
            <Badge tone={automation.is_active ? 'emerald' : 'rose'} mono>
              {automation.is_active ? 'Active' : 'Inactive'}
            </Badge>
            <Badge tone="info" mono>
              {automation.output_mode?.toUpperCase() || 'JSON'}
            </Badge>
            <Badge tone="info" mono>
              <Shield size={10} /> {automation.require_approval ? 'HITL: On' : 'HITL: Off'}
            </Badge>
            {automation.schedule_cron && (
              <Badge tone="info" mono>
                <Clock size={10} /> {automation.schedule_cron}
              </Badge>
            )}
            <Badge tone="neutral" mono>
              <Cpu size={10} /> {formatShortModelName(automation.model)}
            </Badge>
          </div>
          <p className="text-xs text-zinc-400">{automation.description || 'No description'}</p>
        </div>
        <div className="flex gap-1.5">
          <Button variant="secondary" size="sm" onClick={() => onEdit(automation)}>
            <Edit2 size={12} /> Edit
          </Button>
          <Button
            variant="danger"
            size="icon"
            onClick={() => onDelete(automation)}
            aria-label="Delete automation"
          >
            <Trash2 size={13} />
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-zinc-800/80 bg-[#09090b] px-2.5 py-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-400">
            POST
          </span>
          <span className="truncate font-mono text-[11px] text-zinc-400" title={url}>
            {url}
          </span>
        </div>
        <div className="flex gap-1.5">
          <Button variant="secondary" size="sm" onClick={() => onCopy(url, `url-${automation.id}`)}>
            {copiedKey === `url-${automation.id}` ? (
              <Check size={12} className="text-emerald-400" />
            ) : (
              <Copy size={12} />
            )}
            <span>{copiedKey === `url-${automation.id}` ? 'Copied' : 'Copy URL'}</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onCopy(curl, `curl-${automation.id}`)}
          >
            {copiedKey === `curl-${automation.id}` ? (
              <Check size={12} className="text-emerald-400" />
            ) : (
              <Code2 size={12} />
            )}
            <span>cURL</span>
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
        <div className="flex gap-3 font-mono text-[11px]">
          <span>
            Runs: <strong className="text-zinc-200">{automation.execution_count || 0}x</strong>
          </span>
          {automation.last_executed_at && (
            <span>
              Last:{' '}
              <strong className="text-zinc-200">
                {new Date(automation.last_executed_at).toLocaleTimeString()}
              </strong>
            </span>
          )}
        </div>
        <div className="flex gap-1.5">
          <Button variant="secondary" size="sm" onClick={toggleRuns}>
            <History size={11} /> <span>{runsOpen ? 'Hide Runs' : 'Runs'}</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={isTesting}
            onClick={() => onRunTest(automation)}
          >
            <Play size={11} fill={isTesting ? 'none' : 'currentColor'} className="text-amber-400" />
            <span>{isTesting ? 'Running...' : 'Test Run'}</span>
          </Button>
        </div>
      </div>

      {runsOpen && (
        <div className="rounded border border-zinc-800/80 bg-[#09090b] p-2.5 text-xs">
          {runsLoading ? (
            <div className="text-zinc-500">Loading run history...</div>
          ) : runsError ? (
            <div className="text-rose-400">{runsError}</div>
          ) : !runs.length ? (
            <div className="text-zinc-500">No recorded runs yet.</div>
          ) : (
            <div className="space-y-1.5">
              {runs.map((run) => (
                <div key={run.id} className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Badge tone="info" mono>
                      {run.trigger_source}
                    </Badge>
                    <strong
                      className={`font-mono text-[11px] ${
                        run.status === 'error'
                          ? 'text-rose-400'
                          : run.status === 'skipped'
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                      }`}
                    >
                      {run.status.toUpperCase()}
                    </strong>
                    {run.decision && <code className="font-mono">[{run.decision}]</code>}
                    <span className="truncate text-zinc-400">
                      {run.prompt_preview.slice(0, 60)}
                    </span>
                  </div>
                  <span className="font-mono text-[10px] text-zinc-500">
                    {run.duration_ms}ms
                    {run.usage ? ` · ${run.usage.total_tokens.toLocaleString()} tok` : ''} ·{' '}
                    {new Date(run.created_at).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function AutomationsModal({
  isOpen,
  onClose,
  activeUserId = 'default',
  availableModels = [],
  defaultModel,
  onRefreshModels,
  onSelectSession,
  onRefreshSessions,
}: {
  isOpen: boolean;
  onClose: () => void;
  activeUserId?: string;
  availableModels?: ModelCatalogItem[];
  defaultModel?: string;
  onRefreshModels?: () => void;
  onSelectSession?: (sessionId: string) => void;
  onRefreshSessions?: () => void;
}) {
  const [automations, setAutomations] = useState<AutomationItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [view, setView] = useState<'list' | 'form'>('list');
  const [editingAuto, setEditingAuto] = useState<AutomationItem | null>(null);
  const [formValues, setFormValues] = useState<AutomationFormValues>(DEFAULT_CREATE);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testPrompt, setTestPrompt] = useState('Run diagnostics and summarize current status.');
  const [testResult, setTestResult] = useState<AutomationTriggerResult | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AutomationItem | null>(null);
  const { copiedKey, copy } = useCopyToClipboard(2000);

  const fetchAll = useCallback(async (signal?: AbortSignal) => {
    setIsLoading(true);
    try {
      const res = await automationsApi.listAutomations(signal);
      if (res?.automations) setAutomations(res.automations);
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') console.warn('Failed to load automations:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const ctrl = new AbortController();
    void fetchAll(ctrl.signal);
    return () => ctrl.abort();
  }, [isOpen, activeUserId, fetchAll]);

  const openCreate = () => {
    setEditingAuto(null);
    setFormValues(DEFAULT_CREATE);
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
        ...formValues,
        name: formValues.name.trim(),
        slug: formValues.slug.trim() || formValues.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        description: formValues.description.trim(),
        custom_rules: formValues.custom_rules.trim() || undefined,
        system_prompt: formValues.system_prompt.trim() || undefined,
        model: formValues.model.trim(),
        temperature: Number.isFinite(formValues.temperature) ? formValues.temperature : 0.2,
        schedule_cron: formValues.schedule_cron.trim(),
        schedule_prompt: formValues.schedule_prompt.trim(),
      };
      if (editingAuto) await automationsApi.updateAutomation(editingAuto.id, payload);
      else await automationsApi.createAutomation(payload);
      await fetchAll();
      setView('list');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save automation.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        title="Automations & Webhook Triggers"
        subtitle="External webhook triggers & schedules with full session audit trail"
        icon={<Zap size={16} className="text-amber-400" />}
        size="lg"
        headerActions={
          view === 'list' ? (
            <Button variant="primary" size="sm" onClick={openCreate}>
              <Plus size={13} /> New Automation
            </Button>
          ) : undefined
        }
      >
        <AlertBanner variant="error" message={errorMsg} />

        {view === 'list' ? (
          <div className="space-y-3">
            {!automations.length && !isLoading ? (
              <EmptyState
                icon={<Zap size={26} />}
                title="No automations configured"
                description="Create your first webhook endpoint or schedule for automated workflows."
                action={
                  <Button variant="primary" size="sm" onClick={openCreate}>
                    <Plus size={13} /> Create Automation
                  </Button>
                }
              />
            ) : (
              <>
                <div className="space-y-1">
                  <FieldLabel>Test Run Payload Prompt</FieldLabel>
                  <Input
                    mono
                    value={testPrompt}
                    onChange={(e) => setTestPrompt(e.target.value)}
                    placeholder="Enter test prompt for manual run..."
                  />
                </div>
                <div className="space-y-2.5">
                  {automations.map((item) => (
                    <AutomationCard
                      key={item.id}
                      automation={item}
                      activeUserId={activeUserId}
                      isTesting={testingId === item.id}
                      copiedKey={copiedKey}
                      onCopy={copy}
                      onEdit={openEdit}
                      onDelete={setPendingDelete}
                      onRunTest={async (auto) => {
                        setTestingId(auto.id);
                        setTestResult(null);
                        try {
                          const res = await automationsApi.triggerAutomation(auto.slug || auto.id, {
                            prompt: testPrompt,
                            trigger_source: 'manual',
                          });
                          setTestResult(res);
                          await fetchAll();
                          onRefreshSessions?.();
                        } catch (err) {
                          setTestResult({
                            error:
                              err instanceof Error ? err.message : 'Failed to trigger automation',
                          });
                        } finally {
                          setTestingId(null);
                        }
                      }}
                    />
                  ))}
                </div>
              </>
            )}

            {testResult && (
              <div
                className={`rounded-lg border p-3 space-y-2 ${
                  testResult.error
                    ? 'border-rose-500/35 bg-rose-500/10'
                    : 'border-emerald-500/35 bg-emerald-500/10'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                  <span className="flex items-center gap-1.5">
                    {testResult.error ? (
                      <AlertCircle size={15} className="text-rose-400" />
                    ) : (
                      <CheckCircle2 size={15} className="text-emerald-400" />
                    )}
                    {testResult.error
                      ? 'Execution Failed'
                      : `Executed: ${testResult.automation || 'Automation'}`}
                  </span>
                  {testResult.session_id && onSelectSession && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        onSelectSession(testResult.session_id!);
                        onClose();
                      }}
                    >
                      <span>Open Chat Session</span> <ExternalLink size={12} />
                    </Button>
                  )}
                </div>
                <pre className="max-h-56 overflow-auto rounded bg-[#09090b] p-2.5 font-mono text-[11px] text-zinc-200 whitespace-pre-wrap">
                  {JSON.stringify(testResult.result ?? testResult, null, 2)}
                </pre>
              </div>
            )}
          </div>
        ) : (
          <AutomationForm
            values={formValues}
            availableModels={availableModels}
            defaultModel={defaultModel}
            isEditing={Boolean(editingAuto)}
            isSubmitting={isSubmitting}
            onChange={(patch) => setFormValues((p) => ({ ...p, ...patch }))}
            onRefreshModels={onRefreshModels}
            onCancel={() => setView('list')}
            onSubmit={saveForm}
          />
        )}
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(pendingDelete)}
        title="Delete Automation"
        message={`Delete "${pendingDelete?.name ?? ''}"? Existing webhook callers will stop working.`}
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!pendingDelete) return;
          const target = pendingDelete;
          setPendingDelete(null);
          try {
            await automationsApi.deleteAutomation(target.id);
            await fetchAll();
          } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Failed to delete automation.');
          }
        }}
        onCancel={() => setPendingDelete(null)}
      />
    </>
  );
}
