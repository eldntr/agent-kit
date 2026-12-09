import type React from 'react';
import { useRef, useState } from 'react';
import { AlertCircle, BookmarkPlus, CheckCircle2, Play } from 'lucide-react';
import type { ModelCatalogItem, ModelVerifyResult } from '../../shared';
import { modelsApi } from '../api';
import { Button, FieldLabel, Input, Select } from '../ui';

const CUSTOM_OPTION = '__custom__';

export default function ModelPickerField({
  value,
  models,
  onChange,
  onRefreshModels,
  allowEmptyDefault = false,
  defaultModelId,
  label = 'LLM Model',
}: {
  value: string;
  models: ModelCatalogItem[];
  onChange: (nextModel: string) => void;
  onRefreshModels?: () => void;
  allowEmptyDefault?: boolean;
  defaultModelId?: string;
  label?: string;
}) {
  const rawInputRef = useRef<HTMLInputElement | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [verifyResult, setVerifyResult] = useState<ModelVerifyResult | null>(null);

  const trimmed = value.trim();
  const isKnownPreset = models.some((m) => m.model_id === trimmed);
  const selectValue = allowEmptyDefault && !trimmed ? '' : isKnownPreset ? trimmed : CUSTOM_OPTION;
  const testTarget = trimmed || (allowEmptyDefault ? defaultModelId?.trim() || '' : '');
  const canSaveCustom = Boolean(trimmed) && !isKnownPreset;

  const verifyModel = async () => {
    const clean = testTarget.trim();
    if (!clean || /\s/.test(clean)) {
      setVerifyResult({
        status: 'error',
        message: 'Enter a valid model ID without spaces to test.',
      });
      return;
    }
    setIsVerifying(true);
    setVerifyResult(null);
    try {
      setVerifyResult(await modelsApi.verifyModel({ model: clean }));
    } catch (err) {
      setVerifyResult({
        status: 'error',
        model: clean,
        message: err instanceof Error ? err.message : 'Model verification failed.',
      });
    } finally {
      setIsVerifying(false);
    }
  };

  const saveCustomModel = async () => {
    if (!trimmed || /\s/.test(trimmed)) return;
    setIsSaving(true);
    try {
      const res = await modelsApi.saveModel({ model_id: trimmed });
      onRefreshModels?.();
      onChange(res.model.model_id);
      setVerifyResult((prev) =>
        prev?.status === 'online'
          ? prev
          : {
              status: 'online',
              model: res.model.model_id,
              provider: res.model.provider,
              message: `Saved '${res.model.model_id}' to catalog.`,
            }
      );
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

  return (
    <div className="space-y-2">
      <FieldLabel>{label}</FieldLabel>
      <Select
        value={selectValue}
        onChange={(e) => {
          setVerifyResult(null);
          if (e.target.value === CUSTOM_OPTION) {
            rawInputRef.current?.focus();
            return;
          }
          onChange(e.target.value);
        }}
      >
        {allowEmptyDefault && (
          <option value="">Use Default ({defaultModelId || 'Workspace Setting'})</option>
        )}
        {models.map((m) => (
          <option key={m.model_id} value={m.model_id}>
            {m.label} ({m.model_id})
          </option>
        ))}
        {selectValue === CUSTOM_OPTION && (
          <option value={CUSTOM_OPTION}>[Custom] {trimmed || 'Enter raw model ID below...'}</option>
        )}
      </Select>

      <div className="flex items-center gap-2">
        <Input
          ref={rawInputRef}
          type="text"
          mono
          value={value}
          onChange={(e) => {
            setVerifyResult(null);
            onChange(e.target.value);
          }}
          placeholder={
            allowEmptyDefault
              ? 'Raw model ID or leave blank for default...'
              : 'Model ID (e.g. deepseek/deepseek-chat or openai:gpt-4o-mini)'
          }
          className="flex-1"
        />
        <Button
          variant="secondary"
          size="sm"
          disabled={isVerifying || !testTarget}
          onClick={verifyModel}
          title={testTarget ? `Send test prompt to ${testTarget}` : 'Enter a model ID to test'}
        >
          <Play size={11} />
          <span>{isVerifying ? 'Testing...' : 'Test'}</span>
        </Button>
        {canSaveCustom && (
          <Button variant="secondary" size="sm" disabled={isSaving} onClick={saveCustomModel}>
            <BookmarkPlus size={12} />
            <span>{isSaving ? 'Saving...' : 'Save'}</span>
          </Button>
        )}
      </div>

      {verifyResult && (
        <div
          className={`flex items-start gap-1.5 rounded border px-2.5 py-1.5 font-mono text-xs ${
            verifyResult.status === 'online'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-400'
          }`}
        >
          {verifyResult.status === 'online' ? (
            <CheckCircle2 size={13} className="mt-0.5 shrink-0" />
          ) : (
            <AlertCircle size={13} className="mt-0.5 shrink-0" />
          )}
          <span>
            {verifyResult.message}
            {verifyResult.reply_preview ? ` — "${verifyResult.reply_preview}"` : ''}
          </span>
        </div>
      )}
    </div>
  );
}
