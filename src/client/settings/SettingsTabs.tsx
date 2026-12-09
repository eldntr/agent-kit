import React, { useCallback, useEffect, useState } from 'react';
import {
  Brain,
  Check,
  Code,
  Copy,
  ExternalLink,
  KeyRound,
  Plus,
  RotateCcw,
  Save,
  Server,
  ShieldCheck,
  Thermometer,
  Trash2,
} from 'lucide-react';
import type {
  ApiKeyItem,
  ApprovalMode,
  McpServerStatusEntry,
  ModelCatalogItem,
  UserMemoryItem,
} from '../../shared';
import { authApi } from '../api';
import { AlertBanner, Button, FieldLabel, Input, Select, Textarea } from '../ui';
import ModelPickerField from '../models/ModelPickerField';

const CARD_CLS = 'rounded-lg border border-zinc-800 bg-zinc-950/50 p-3.5 space-y-2.5';
const ROW_CLS =
  'flex items-center justify-between gap-2 rounded-md border border-zinc-800/80 bg-[#111114] px-3 py-2';

export function ModelSettingsTab({
  modelId,
  availableModels,
  temperature,
  approvalMode,
  fallbackModelsText,
  activeUserId,
  onModelChange,
  onRefreshModels,
  onTemperatureChange,
  onApprovalModeChange,
  onFallbackModelsTextChange,
}: {
  modelId: string;
  availableModels: ModelCatalogItem[];
  temperature: number;
  approvalMode: ApprovalMode;
  fallbackModelsText: string;
  activeUserId: string;
  onModelChange: (model: string) => void;
  onRefreshModels?: () => void;
  onTemperatureChange: (temp: number) => void;
  onApprovalModeChange: (mode: ApprovalMode) => void;
  onFallbackModelsTextChange: (value: string) => void;
}) {
  return (
    <div className="space-y-4">
      <ModelPickerField
        label="Default LLM Model"
        value={modelId}
        models={availableModels}
        onChange={onModelChange}
        onRefreshModels={onRefreshModels}
      />

      <div>
        <FieldLabel>Fallback Models (Comma-separated, optional)</FieldLabel>
        <Input
          type="text"
          mono
          value={fallbackModelsText}
          onChange={(e) => onFallbackModelsTextChange(e.target.value)}
          placeholder="e.g. openai:gpt-4o-mini, anthropic/claude-3.5-haiku"
        />
        <p className="mt-1 text-[11px] text-zinc-500">
          Automatically tried in order if the primary model rate-limits or fails.
        </p>
      </div>

      <div className={CARD_CLS}>
        <div className="flex items-center justify-between text-xs">
          <span className="flex items-center gap-1.5 font-semibold text-zinc-200">
            <Thermometer size={14} className="text-zinc-400" /> Temperature
          </span>
          <span className="font-mono text-zinc-200">{temperature}</span>
        </div>
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={temperature}
          onChange={(e) => onTemperatureChange(parseFloat(e.target.value))}
          className="w-full accent-zinc-200 cursor-pointer"
        />
        <div className="flex justify-between font-mono text-[10px] text-zinc-500">
          <span>0.0 (Deterministic)</span>
          <span>0.3 (Default)</span>
          <span>1.0 (Creative)</span>
        </div>
      </div>

      <div className={CARD_CLS}>
        <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
          <ShieldCheck size={14} className="text-emerald-400" />
          <span>Tool Execution Approval (Human-in-the-Loop)</span>
        </div>
        <Select
          value={approvalMode}
          onChange={(e) => onApprovalModeChange(e.target.value as ApprovalMode)}
        >
          <option value="side_effects">
            Side-Effect Tools (Recommended — confirm Linux/Python sandbox &amp; mutations)
          </option>
          <option value="off">Off (Autonomous — run all tools without asking)</option>
          <option value="all">Every Tool Call (Strict manual confirmation)</option>
        </Select>
        <p className="text-[11px] text-zinc-500">
          Applies to interactive chats for <code className="font-mono">@{activeUserId}</code>.
          Pending approvals are persisted and resume automatically after your decision.
        </p>
      </div>

      <div className="rounded-md border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-xs text-zinc-400">
        Sets default model, failover list, temperature, and HITL gate for workspace{' '}
        <code className="font-mono text-zinc-200">@{activeUserId}</code>.
      </div>
    </div>
  );
}

export function PromptSettingsTab({
  systemPrompt,
  customRules,
  isLoadingPrompt,
  canReset,
  onSystemPromptChange,
  onCustomRulesChange,
  onResetPrompt,
  onSavePromptToDb,
}: {
  systemPrompt: string;
  customRules: string;
  isLoadingPrompt: boolean;
  canReset: boolean;
  onSystemPromptChange: (val: string) => void;
  onCustomRulesChange: (val: string) => void;
  onResetPrompt: () => void;
  onSavePromptToDb: () => void;
}) {
  return (
    <div className="space-y-4">
      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <FieldLabel className="mb-0">
            Base System Prompt (MongoDB: prompts/system_prompt)
          </FieldLabel>
          <div className="flex gap-1.5">
            <Button variant="secondary" size="sm" disabled={!canReset} onClick={onResetPrompt}>
              <RotateCcw size={11} /> Reset
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={!systemPrompt.trim()}
              onClick={onSavePromptToDb}
            >
              <Save size={11} /> Save to DB
            </Button>
          </div>
        </div>
        <Textarea
          rows={8}
          mono
          value={systemPrompt}
          onChange={(e) => onSystemPromptChange(e.target.value)}
          placeholder={
            isLoadingPrompt
              ? 'Loading base system prompt from MongoDB...'
              : 'Enter system prompt...'
          }
        />
      </div>

      <div>
        <FieldLabel>Additional User Directives / Custom Rules</FieldLabel>
        <Textarea
          rows={4}
          value={customRules}
          onChange={(e) => onCustomRulesChange(e.target.value)}
          placeholder={
            'Example:\n- Summarize key evidence before giving a final answer\n- Keep explanations concise unless deep detail is requested'
          }
        />
        <p className="mt-1 text-[11px] text-zinc-500">
          Appended automatically to the end of the system prompt on each request.
        </p>
      </div>
    </div>
  );
}

export function AccessAndMemoryTab({ activeUserId }: { activeUserId: string }) {
  const [keys, setKeys] = useState<ApiKeyItem[]>([]);
  const [memories, setMemories] = useState<UserMemoryItem[]>([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [newKeyName, setNewKeyName] = useState('');
  const [createdRawKey, setCreatedRawKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [newMem, setNewMem] = useState('');
  const [newMemCat, setNewMemCat] = useState('preference');

  const loadAll = useCallback(async (signal?: AbortSignal) => {
    setErrorMsg('');
    try {
      const [k, m] = await Promise.all([
        authApi.listApiKeys(signal),
        authApi.listUserMemories(signal),
      ]);
      setKeys(k.api_keys || []);
      setMemories(m.memories || []);
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setErrorMsg(
          err instanceof Error ? err.message : 'Failed to load API keys and user memories.'
        );
      }
    }
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    void loadAll(ctrl.signal);
    return () => ctrl.abort();
  }, [activeUserId, loadAll]);

  return (
    <div className="space-y-4">
      <AlertBanner variant="error" message={errorMsg} />

      <div className={CARD_CLS}>
        <div className="flex items-center justify-between text-xs">
          <span className="flex items-center gap-1.5 font-semibold text-zinc-200">
            <KeyRound size={14} className="text-zinc-400" /> API Keys ({keys.length})
          </span>
          <span className="text-[11px] text-zinc-500">Bearer token for webhooks &amp; scripts</span>
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newKeyName.trim()) return;
            setErrorMsg('');
            try {
              const res = await authApi.createApiKey(newKeyName.trim());
              setCreatedRawKey(res.key);
              setNewKeyName('');
              await loadAll();
            } catch (err) {
              setErrorMsg(err instanceof Error ? err.message : 'Failed to create API key.');
            }
          }}
          className="flex gap-2"
        >
          <Input
            value={newKeyName}
            onChange={(e) => setNewKeyName(e.target.value)}
            placeholder="Key label (e.g. Webhook Runner)"
            className="flex-1"
          />
          <Button type="submit" variant="secondary" size="sm">
            <Plus size={12} /> Create Key
          </Button>
        </form>

        {createdRawKey && (
          <div className="flex items-center justify-between gap-2 rounded border border-emerald-500/30 bg-emerald-500/10 px-3 py-2">
            <code className="truncate font-mono text-xs text-emerald-300">{createdRawKey}</code>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                navigator.clipboard.writeText(createdRawKey);
                setCopiedKey(true);
                setTimeout(() => setCopiedKey(false), 1800);
              }}
            >
              {copiedKey ? <Check size={12} /> : <Copy size={12} />}
              {copiedKey ? 'Copied' : 'Copy'}
            </Button>
          </div>
        )}

        <div className="space-y-1.5">
          {!keys.length ? (
            <span className="text-xs text-zinc-500">No API keys created yet.</span>
          ) : (
            keys.map((k) => (
              <div key={k.id} className={ROW_CLS}>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-zinc-200">{k.name}</div>
                  <div className="font-mono text-[11px] text-zinc-500">
                    <code>{k.prefix}...</code> · Created{' '}
                    {new Date(k.created_at).toLocaleDateString()}
                  </div>
                </div>
                <Button
                  variant="danger"
                  size="icon"
                  onClick={async () => {
                    try {
                      await authApi.revokeApiKey(k.id);
                      setKeys((p) => p.filter((x) => x.id !== k.id));
                    } catch (err) {
                      setErrorMsg(err instanceof Error ? err.message : 'Failed to revoke API key.');
                    }
                  }}
                >
                  <Trash2 size={12} />
                </Button>
              </div>
            ))
          )}
        </div>
      </div>

      <div className={CARD_CLS}>
        <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
          <Brain size={14} className="text-zinc-400" /> Long-Term User Memory ({memories.length})
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newMem.trim()) return;
            setErrorMsg('');
            try {
              const res = await authApi.saveUserMemory({
                content: newMem.trim(),
                category: newMemCat,
              });
              setMemories((p) => [res.memory, ...p]);
              setNewMem('');
            } catch (err) {
              setErrorMsg(err instanceof Error ? err.message : 'Failed to save memory.');
            }
          }}
          className="flex flex-wrap gap-2"
        >
          <Select value={newMemCat} onChange={(e) => setNewMemCat(e.target.value)} className="w-32">
            <option value="preference">Preference</option>
            <option value="fact">Fact</option>
            <option value="workflow">Workflow</option>
            <option value="general">General</option>
          </Select>
          <Input
            value={newMem}
            onChange={(e) => setNewMem(e.target.value)}
            placeholder="e.g. Always answer concisely in Indonesian"
            className="flex-1 min-w-44"
          />
          <Button type="submit" variant="secondary" size="sm">
            <Plus size={12} /> Remember
          </Button>
        </form>

        <div className="max-h-56 overflow-y-auto space-y-1.5">
          {!memories.length ? (
            <span className="text-xs text-zinc-500">No cross-session memories stored yet.</span>
          ) : (
            memories.map((mem) => (
              <div key={mem.id} className={ROW_CLS}>
                <div className="min-w-0">
                  <div className="text-xs text-zinc-200">{mem.content}</div>
                  <div className="font-mono text-[10px] text-zinc-500">{mem.category}</div>
                </div>
                <Button
                  variant="danger"
                  size="icon"
                  onClick={async () => {
                    try {
                      await authApi.deleteUserMemory(mem.id);
                      setMemories((p) => p.filter((x) => x.id !== mem.id));
                    } catch (err) {
                      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete memory.');
                    }
                  }}
                >
                  <Trash2 size={12} />
                </Button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function McpEcosystemTab({
  servers,
  onOpenMcpHub,
}: {
  servers: Record<string, McpServerStatusEntry>;
  onOpenMcpHub: () => void;
}) {
  const entries = Object.entries(servers);
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-zinc-200">
          Registered System MCP Servers ({entries.length})
        </span>
        <Button variant="secondary" size="sm" onClick={onOpenMcpHub}>
          <span>Open MCP Hub</span> <ExternalLink size={12} />
        </Button>
      </div>
      <div className="space-y-2">
        {entries.map(([name, conf]) => (
          <div key={name} className={ROW_CLS}>
            <div className="flex min-w-0 items-center gap-2.5">
              <Server size={15} className="shrink-0 text-zinc-400" />
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-zinc-100">
                  {name.replace(/_/g, ' ')}
                </div>
                <div className="truncate font-mono text-[11px] text-zinc-500">{conf.url}</div>
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[10px] text-emerald-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              {conf.transport?.toUpperCase() || 'SSE'}
            </span>
          </div>
        ))}
        <div className={ROW_CLS}>
          <div className="flex items-center gap-2.5">
            <Code size={15} className="shrink-0 text-amber-400" />
            <div>
              <div className="text-xs font-semibold text-zinc-100">Linux Container Sandbox</div>
              <div className="text-[11px] text-zinc-500">
                Isolated remote Linux container per account (bash &amp; Python)
              </div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            Isolated Container
          </span>
        </div>
      </div>
    </div>
  );
}
