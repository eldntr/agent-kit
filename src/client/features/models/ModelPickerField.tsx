import React, { useRef } from 'react';
import { AlertCircle, BookmarkPlus, CheckCircle2, Play } from 'lucide-react';
import type { ModelCatalogItem } from '../../../shared';
import { Button, FieldLabel, Input, Select } from '../../ui';
import { useModelActions } from './useModelActions';
import styles from './model-picker.module.css';

const CUSTOM_OPTION = '__custom__';

interface ModelPickerFieldProps {
  value: string;
  models: ModelCatalogItem[];
  onChange: (nextModel: string) => void;
  onRefreshModels?: () => void;
  allowEmptyDefault?: boolean;
  defaultModelId?: string;
  label?: string;
}

export default function ModelPickerField({
  value,
  models,
  onChange,
  onRefreshModels,
  allowEmptyDefault = false,
  defaultModelId,
  label = 'LLM Model',
}: ModelPickerFieldProps) {
  const rawInputRef = useRef<HTMLInputElement | null>(null);
  const {
    isVerifying,
    isSaving,
    verifyResult,
    clearVerifyResult,
    verifyModel,
    saveModel,
  } = useModelActions({ onRefreshModels });

  const trimmedValue = value.trim();
  const isKnownPreset = models.some((m) => m.model_id === trimmedValue);
  const selectValue =
    allowEmptyDefault && !trimmedValue
      ? ''
      : isKnownPreset
      ? trimmedValue
      : CUSTOM_OPTION;

  const testTarget =
    trimmedValue || (allowEmptyDefault ? defaultModelId?.trim() || '' : '');
  const canSaveCustom = Boolean(trimmedValue) && !isKnownPreset;

  const handleSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const next = e.target.value;
    clearVerifyResult();
    if (next === CUSTOM_OPTION) {
      rawInputRef.current?.focus();
      return;
    }
    onChange(next);
  };

  return (
    <div className={styles.wrapper}>
      <FieldLabel>{label}</FieldLabel>

      <Select value={selectValue} onChange={handleSelectChange}>
        {allowEmptyDefault && (
          <option value="">
            Use Default ({defaultModelId || 'Workspace Setting'})
          </option>
        )}
        {models.map((m) => (
          <option key={m.model_id} value={m.model_id}>
            {m.label} ({m.model_id})
          </option>
        ))}
        {selectValue === CUSTOM_OPTION && (
          <option value={CUSTOM_OPTION}>
            [Custom] {trimmedValue || 'Enter raw model ID below...'}
          </option>
        )}
      </Select>

      <div className={styles.rawRow}>
        <Input
          ref={rawInputRef}
          type="text"
          mono
          value={value}
          onChange={(e) => {
            clearVerifyResult();
            onChange(e.target.value);
          }}
          placeholder={
            allowEmptyDefault
              ? 'Raw model ID or leave blank for default...'
              : 'Raw model ID (e.g. deepseek/deepseek-chat)'
          }
          className={styles.rawInput}
        />

        <Button
          variant="secondary"
          size="sm"
          disabled={isVerifying || !testTarget}
          onClick={() => verifyModel(testTarget)}
          title={
            testTarget
              ? `Send test prompt to ${testTarget}`
              : 'Enter a model ID to test'
          }
        >
          <Play size={11} />
          <span>{isVerifying ? 'Testing...' : 'Test'}</span>
        </Button>

        {canSaveCustom && (
          <Button
            variant="secondary"
            size="sm"
            disabled={isSaving}
            onClick={async () => {
              const savedId = await saveModel(trimmedValue);
              if (savedId) onChange(savedId);
            }}
            title="Save custom model ID to database catalog"
          >
            <BookmarkPlus size={12} />
            <span>{isSaving ? 'Saving...' : 'Save'}</span>
          </Button>
        )}
      </div>

      {verifyResult && (
        <div
          className={`${styles.statusLine} ${
            verifyResult.status === 'online'
              ? styles.statusOnline
              : styles.statusError
          }`}
        >
          {verifyResult.status === 'online' ? (
            <CheckCircle2 size={13} className={styles.statusIcon} />
          ) : (
            <AlertCircle size={13} className={styles.statusIcon} />
          )}
          <span>
            {verifyResult.message}
            {verifyResult.reply_preview ? (
              <span className={styles.previewText}>
                — &ldquo;{verifyResult.reply_preview}&rdquo;
              </span>
            ) : null}
          </span>
        </div>
      )}
    </div>
  );
}
