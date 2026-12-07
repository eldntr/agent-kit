import type React from 'react';
import { useMemo, useState } from 'react';
import { AlertCircle, BookmarkPlus, Check, CheckCircle2, Cpu, Play, Trash2 } from 'lucide-react';
import type { ModelCatalogItem, ModelVerifyResult } from '../../../shared';
import { modelsApi } from '../../api';
import { formatProviderBadge } from '../../models/models';

export default function ModelSelectorPopover({
  selectedModel,
  models,
  onSelectModel,
  onRefreshModels,
  onClose,
}: {
  selectedModel: string;
  models: ModelCatalogItem[];
  onSelectModel: (modelId: string) => void;
  onRefreshModels?: () => void;
  onClose: () => void;
}) {
  const [rawInput, setRawInput] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [verifyResult, setVerifyResult] = useState<ModelVerifyResult | null>(null);

  const trimmed = rawInput.trim();
  const isValidRaw = Boolean(trimmed) && !/\s/.test(trimmed);
  const testTarget = trimmed || selectedModel;
  const alreadySaved = models.some((m) => m.model_id === trimmed);

  const filteredModels = useMemo(() => {
    const q = trimmed.toLowerCase();
    if (!q) return models;
    return models.filter(
      (m) =>
        m.model_id.toLowerCase().includes(q) ||
        m.label.toLowerCase().includes(q) ||
        m.provider.toLowerCase().includes(q)
    );
  }, [models, trimmed]);

  const handleVerify = async () => {
    const clean = testTarget.trim();
    if (!clean || /\s/.test(clean)) return;
    setIsVerifying(true);
    setVerifyResult(null);
    try {
      setVerifyResult(await modelsApi.verifyModel({ model: clean }));
    } catch (err) {
      setVerifyResult({
        status: 'error',
        model: clean,
        message: err instanceof Error ? err.message : 'Verification failed.',
      });
    } finally {
      setIsVerifying(false);
    }
  };

  const handleSave = async () => {
    if (!isValidRaw) return;
    setIsSaving(true);
    try {
      const res = await modelsApi.saveModel({ model_id: trimmed });
      onRefreshModels?.();
      onSelectModel(res.model.model_id);
      setVerifyResult({
        status: 'online',
        model: res.model.model_id,
        provider: res.model.provider,
        message: `Saved '${res.model.model_id}' to catalog.`,
      });
    } catch (err) {
      setVerifyResult({
        status: 'error',
        model: trimmed,
        message: err instanceof Error ? err.message : 'Failed to save model.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleApplyRaw = () => {
    if (!isValidRaw) return;
    onSelectModel(trimmed);
    onClose();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (isValidRaw) handleApplyRaw();
      else if (filteredModels[0]) {
        onSelectModel(filteredModels[0].model_id);
        onClose();
      }
    }
  };

  return (
    <div className="absolute bottom-[calc(100%+8px)] left-0 z-40 flex w-[min(440px,100%)] flex-col gap-1.5 rounded-lg border border-zinc-800 bg-[#09090b] p-2 shadow-2xl">
      <div className="flex items-center justify-between px-1 text-[11px] text-zinc-400">
        <span className="flex items-center gap-1 font-medium text-zinc-200">
          <Cpu size={12} /> Model Selector
        </span>
        <span className="font-mono text-[10px] text-zinc-500" title={selectedModel}>
          Session Model
        </span>
      </div>

      <div className="space-y-1.5 border-b border-zinc-800/80 pb-2">
        <input
          type="text"
          autoFocus
          value={rawInput}
          onChange={(e) => {
            setVerifyResult(null);
            setRawInput(e.target.value);
          }}
          onKeyDown={onKeyDown}
          placeholder="Filter or enter model ID (e.g. deepseek/deepseek-chat or openai:gpt-4o-mini)..."
          className="w-full rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-zinc-600"
        />

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={isVerifying || !testTarget}
            onClick={handleVerify}
            className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-1 font-mono text-[11px] font-semibold text-zinc-200 hover:bg-zinc-800 disabled:opacity-45 cursor-pointer"
          >
            <Play size={10} /> {isVerifying ? 'Testing...' : 'Test'}
          </button>
          {isValidRaw && (
            <>
              <button
                type="button"
                onClick={handleApplyRaw}
                className="inline-flex items-center gap-1 rounded bg-zinc-100 px-2.5 py-1 font-mono text-[11px] font-semibold text-zinc-950 hover:bg-white cursor-pointer"
              >
                Use
              </button>
              {!alreadySaved && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSave}
                  className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-1 font-mono text-[11px] font-semibold text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                >
                  <BookmarkPlus size={11} /> {isSaving ? 'Saving...' : 'Save'}
                </button>
              )}
            </>
          )}
        </div>

        {verifyResult && (
          <div
            className={`flex items-start gap-1.5 rounded border px-2 py-1 font-mono text-[11px] ${
              verifyResult.status === 'online'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-400'
            }`}
          >
            {verifyResult.status === 'online' ? (
              <CheckCircle2 size={12} className="mt-0.5 shrink-0" />
            ) : (
              <AlertCircle size={12} className="mt-0.5 shrink-0" />
            )}
            <span>
              {verifyResult.message}
              {verifyResult.reply_preview ? ` — "${verifyResult.reply_preview}"` : ''}
            </span>
          </div>
        )}
      </div>

      <div className="max-h-56 overflow-y-auto space-y-0.5">
        {!filteredModels.length ? (
          <div className="px-2 py-3 text-center text-xs text-zinc-500">
            {isValidRaw
              ? `No catalog match. Click "Use" or "Test" for "${trimmed}".`
              : 'No models available in catalog.'}
          </div>
        ) : (
          filteredModels.map((item) => {
            const selected = item.model_id === selectedModel;
            return (
              <div
                key={item.model_id}
                className={`flex items-center justify-between gap-1 rounded-md px-2 py-1.5 ${
                  selected ? 'bg-zinc-900' : 'hover:bg-zinc-900/60'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectModel(item.model_id);
                    onClose();
                  }}
                  className="min-w-0 flex-1 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-1.5 text-xs">
                    <span className="truncate font-medium text-zinc-100">{item.label}</span>
                    <span className="rounded border border-zinc-800 bg-zinc-950 px-1 py-0.5 font-mono text-[9px] text-zinc-400">
                      {formatProviderBadge(item.provider, item.model_id)}
                    </span>
                    {selected && <Check size={12} className="shrink-0 text-emerald-400" />}
                  </div>
                  <div className="truncate font-mono text-[10px] text-zinc-500">
                    {item.model_id}
                  </div>
                </button>
                {!item.is_system && (
                  <button
                    type="button"
                    onClick={async (e) => {
                      e.stopPropagation();
                      try {
                        await modelsApi.deleteModel(item.model_id);
                        onRefreshModels?.();
                      } catch {
                        // ignore
                      }
                    }}
                    title={`Delete saved model ${item.model_id}`}
                    className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
