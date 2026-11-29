import React, { useState, useMemo } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  Check,
  CheckCircle2,
  Cpu,
  Play,
  Trash2,
} from 'lucide-react';
import { useModelActions } from '../../models/useModelActions';
import type { ModelCatalogItem } from '../../../../shared';
import styles from './chat-input.module.css';

interface ModelSelectorPopoverProps {
  selectedModel: string;
  models: ModelCatalogItem[];
  onSelectModel: (modelId: string) => void;
  onRefreshModels?: () => void;
  onClose: () => void;
}

export default function ModelSelectorPopover({
  selectedModel,
  models,
  onSelectModel,
  onRefreshModels,
  onClose,
}: ModelSelectorPopoverProps) {
  const [rawInput, setRawInput] = useState('');

  const {
    isVerifying,
    isSaving,
    verifyResult,
    clearVerifyResult,
    verifyModel,
    saveModel,
    deleteModel,
  } = useModelActions({ onRefreshModels });

  const trimmedInput = rawInput.trim();
  const isValidRawInput = Boolean(trimmedInput) && !/\s/.test(trimmedInput);
  const testTarget = trimmedInput || selectedModel;
  const alreadySaved = models.some((m) => m.model_id === trimmedInput);

  const filteredModels = useMemo(() => {
    const q = trimmedInput.toLowerCase();
    if (!q) return models;
    return models.filter(
      (m) =>
        m.model_id.toLowerCase().includes(q) ||
        m.label.toLowerCase().includes(q) ||
        m.provider.toLowerCase().includes(q)
    );
  }, [models, trimmedInput]);

  const handleApplyRaw = () => {
    if (!isValidRawInput) return;
    onSelectModel(trimmedInput);
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (isValidRawInput) {
        handleApplyRaw();
      } else if (filteredModels[0]) {
        onSelectModel(filteredModels[0].model_id);
        onClose();
      }
    }
  };

  return (
    <div className={`${styles.popover} ${styles.modelPopover}`}>
      <div className={styles.popoverHeader}>
        <span className={styles.popoverTitle}>
          <Cpu size={12} /> Model Selector
        </span>
        <span className={styles.popoverHint} title={selectedModel}>
          Session Model
        </span>
      </div>

      <div className={styles.modelRawSection}>
        <input
          type="text"
          autoFocus
          value={rawInput}
          onChange={(e) => {
            clearVerifyResult();
            setRawInput(e.target.value);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Filter or enter raw model ID (e.g. openai/gpt-4o)..."
          className={styles.modelRawInput}
        />

        <div className={styles.modelActionBar}>
          <button
            type="button"
            disabled={isVerifying || !testTarget}
            onClick={() => verifyModel(testTarget)}
            className={styles.modelMiniBtn}
            title={`Test ${testTarget}`}
          >
            <Play size={10} />
            <span>{isVerifying ? 'Testing...' : 'Test'}</span>
          </button>

          {isValidRawInput && (
            <>
              <button
                type="button"
                onClick={handleApplyRaw}
                className={`${styles.modelMiniBtn} ${styles.modelMiniBtnPrimary}`}
                title="Use this raw model ID for the current chat"
              >
                Use
              </button>
              {!alreadySaved && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={async () => {
                    const savedId = await saveModel(trimmedInput);
                    if (savedId) {
                      onSelectModel(savedId);
                    }
                  }}
                  className={styles.modelMiniBtn}
                  title="Save to catalog and select"
                >
                  <BookmarkPlus size={11} />
                  <span>{isSaving ? 'Saving...' : 'Save'}</span>
                </button>
              )}
            </>
          )}
        </div>

        {verifyResult && (
          <div
            className={`${styles.modelVerifyStatus} ${
              verifyResult.status === 'online'
                ? styles.modelVerifyOnline
                : styles.modelVerifyError
            }`}
          >
            {verifyResult.status === 'online' ? (
              <CheckCircle2 size={12} style={{ flexShrink: 0 }} />
            ) : (
              <AlertCircle size={12} style={{ flexShrink: 0 }} />
            )}
            <span>
              {verifyResult.message}
              {verifyResult.reply_preview
                ? ` — "${verifyResult.reply_preview}"`
                : ''}
            </span>
          </div>
        )}
      </div>

      <div className={styles.mentionList}>
        {filteredModels.length === 0 ? (
          <div className={styles.mentionEmpty}>
            {isValidRawInput
              ? `No catalog match. Click "Use" or "Test" for "${trimmedInput}".`
              : 'No models available in catalog.'}
          </div>
        ) : (
          filteredModels.map((item) => {
            const isSelected = item.model_id === selectedModel;
            return (
              <div
                key={item.model_id}
                className={`${styles.modelOptionRow} ${
                  isSelected ? styles.modelOptionRowActive : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectModel(item.model_id);
                    onClose();
                  }}
                  className={styles.modelOptionBtn}
                >
                  <div className={styles.modelOptionTop}>
                    <span className={styles.modelOptionLabel}>
                      {item.label}
                    </span>
                    <span className={styles.mentionCatBadge}>OR</span>
                    {isSelected && (
                      <Check
                        size={12}
                        style={{ color: 'var(--accent-emerald-text)', flexShrink: 0 }}
                      />
                    )}
                  </div>
                  <span className={styles.modelOptionId}>{item.model_id}</span>
                </button>

                {!item.is_system && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteModel(item.model_id);
                    }}
                    title={`Delete saved model ${item.model_id}`}
                    aria-label={`Delete ${item.model_id}`}
                    className={styles.modelDeleteBtn}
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
