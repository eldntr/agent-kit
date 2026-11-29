import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  ArrowUp,
  AtSign,
  ChevronDown,
  Cpu,
  Paperclip,
  Plus,
  Square,
  X,
} from 'lucide-react';
import { useClickOutside } from '../../../hooks/useBrowserHooks';
import type {
  ChatAttachment,
  ModelCatalogItem,
  SkillItem,
} from '../../../../shared';
import { DEFAULT_MODEL_ID, formatShortModelName } from '../../models/models';
import { useChatAttachments } from '../hooks/useChatAttachments';
import {
  MentionedSkillChips,
  QuickActionsMenu,
  SkillMentionPopover,
} from './ChatInputMenus';
import ModelSelectorPopover from './ModelSelectorPopover';
import { useSkillMention } from './useSkillMention';
import styles from './chat-input.module.css';

interface ChatInputProps {
  input: string;
  setInput: (next: string | ((prev: string) => string)) => void;
  onSend: (customPrompt?: string, attachments?: ChatAttachment[]) => void;
  onStop?: () => void;
  isLoading: boolean;
  availableSkills?: SkillItem[];
  onOpenSkills?: () => void;
  onOpenMCP?: () => void;
  selectedModel?: string;
  availableModels?: ModelCatalogItem[];
  onSelectModel?: (modelId: string) => void;
  onRefreshModels?: () => void;
}

export default function ChatInput({
  input,
  setInput,
  onSend,
  onStop,
  isLoading,
  availableSkills = [],
  onOpenSkills,
  onOpenMCP,
  selectedModel = DEFAULT_MODEL_ID,
  availableModels = [],
  onSelectModel,
  onRefreshModels,
}: ChatInputProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isPlusMenuOpen, setIsPlusMenuOpen] = useState(false);
  const [isModelMenuOpen, setIsModelMenuOpen] = useState(false);

  const {
    attachments,
    attachError,
    handleFilesSelected,
    removeAttachment,
    consumeAttachments,
  } = useChatAttachments();

  const {
    mentionState,
    mentionedSkills,
    filteredSkills,
    selectedIndex,
    setSelectedIndex,
    checkMentionTrigger,
    closeMention,
    selectSkillMention,
    triggerAtSign,
    removeMentionedSkill,
  } = useSkillMention({
    input,
    setInput,
    availableSkills,
    textareaRef,
  });

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(
        textareaRef.current.scrollHeight,
        180
      )}px`;
    }
  }, [input]);

  const handleCloseAllMenus = useCallback(() => {
    setIsPlusMenuOpen(false);
    setIsModelMenuOpen(false);
    closeMention();
  }, [closeMention]);

  useClickOutside(
    containerRef,
    isPlusMenuOpen || isModelMenuOpen || mentionState.isOpen,
    handleCloseAllMenus,
    handleCloseAllMenus
  );

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const newVal = e.target.value;
    const cursorPos = e.target.selectionStart ?? newVal.length;
    setInput(newVal);
    if (checkMentionTrigger(newVal, cursorPos)) {
      setIsPlusMenuOpen(false);
      setIsModelMenuOpen(false);
    }
  };

  const handleSubmitWithAttachments = () => {
    if (isLoading) return;
    if (!input.trim() && attachments.length === 0) return;
    const toSend = consumeAttachments();
    onSend(undefined, toSend);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionState.isOpen && filteredSkills.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % filteredSkills.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex(
          (prev) => (prev - 1 + filteredSkills.length) % filteredSkills.length
        );
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const chosen = filteredSkills[selectedIndex] || filteredSkills[0];
        if (chosen) selectSkillMention(chosen);
        return;
      }
    }

    if ((mentionState.isOpen || isModelMenuOpen) && e.key === 'Escape') {
      e.preventDefault();
      handleCloseAllMenus();
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleCloseAllMenus();
      handleSubmitWithAttachments();
    }
  };

  const canSend =
    (Boolean(input.trim()) || attachments.length > 0) && !isLoading;
  const effectiveModel = selectedModel.trim() || DEFAULT_MODEL_ID;

  return (
    <div ref={containerRef} className={styles.container}>
      {mentionState.isOpen && (
        <SkillMentionPopover
          query={mentionState.query}
          skills={filteredSkills}
          selectedIndex={selectedIndex}
          onHoverIndex={setSelectedIndex}
          onSelectSkill={(skill) => {
            selectSkillMention(skill);
            setIsPlusMenuOpen(false);
            setIsModelMenuOpen(false);
          }}
          onOpenSkills={
            onOpenSkills
              ? () => {
                  closeMention();
                  onOpenSkills();
                }
              : undefined
          }
        />
      )}

      {isPlusMenuOpen && (
        <QuickActionsMenu
          skills={availableSkills}
          onSelectSkill={(skill) => {
            selectSkillMention(skill);
            setIsPlusMenuOpen(false);
          }}
          onTriggerAtSign={() => {
            setIsPlusMenuOpen(false);
            triggerAtSign();
          }}
          onOpenSkills={
            onOpenSkills
              ? () => {
                  setIsPlusMenuOpen(false);
                  onOpenSkills();
                }
              : undefined
          }
          onOpenMCP={
            onOpenMCP
              ? () => {
                  setIsPlusMenuOpen(false);
                  onOpenMCP();
                }
              : undefined
          }
        />
      )}

      {isModelMenuOpen && onSelectModel && (
        <ModelSelectorPopover
          selectedModel={effectiveModel}
          models={availableModels}
          onSelectModel={onSelectModel}
          onRefreshModels={onRefreshModels}
          onClose={() => setIsModelMenuOpen(false)}
        />
      )}

      <MentionedSkillChips
        skills={mentionedSkills}
        onRemoveSkill={removeMentionedSkill}
      />

      {attachments.length > 0 && (
        <div className={styles.attachmentList}>
          {attachments.map((att, idx) => (
            <span key={`${att.name}-${idx}`} className={styles.attachmentChip}>
              <span>{att.data_url ? '🖼' : '📄'}</span>
              <span className={styles.attachmentName}>{att.name}</span>
              <button
                type="button"
                onClick={() => removeAttachment(idx)}
                aria-label={`Remove ${att.name}`}
                className={styles.attachmentRemoveBtn}
              >
                <X size={11} />
              </button>
            </span>
          ))}
        </div>
      )}

      {attachError && (
        <div className={styles.attachmentError}>{attachError}</div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,.txt,.md,.csv,.json,.py,.js,.ts,.tsx,.yaml,.yml,.log"
        className={styles.hiddenFileInput}
        onChange={handleFilesSelected}
      />

      <div className={styles.inputRow}>
        <button
          type="button"
          title="Quick skill & tooling menu"
          aria-label="Quick actions"
          onClick={() => {
            setIsPlusMenuOpen((prev) => !prev);
            setIsModelMenuOpen(false);
            closeMention();
          }}
          className={`${styles.plusBtn} ${
            isPlusMenuOpen ? styles.plusBtnOpen : ''
          }`.trim()}
        >
          <Plus size={16} />
        </button>

        <textarea
          ref={textareaRef}
          rows={1}
          value={input}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          placeholder='Ask anything, type "@" to invoke a skill, or attach files...'
          className={styles.textarea}
        />

        <div className={styles.rightActions}>
          <button
            type="button"
            title="Attach image or text file"
            aria-label="Attach file"
            onClick={() => fileInputRef.current?.click()}
            className={styles.atBtn}
          >
            <Paperclip size={14} />
          </button>

          <button
            type="button"
            title="Insert skill mention (@)"
            aria-label="Insert skill mention"
            onClick={() => {
              setIsPlusMenuOpen(false);
              setIsModelMenuOpen(false);
              triggerAtSign();
            }}
            className={`${styles.atBtn} ${
              mentionState.isOpen ? styles.atBtnActive : ''
            }`.trim()}
          >
            <AtSign size={15} />
          </button>

          {isLoading && onStop ? (
            <button
              type="button"
              onClick={onStop}
              title="Stop generating"
              aria-label="Stop generating"
              className={styles.stopBtn}
            >
              <Square size={12} fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSubmitWithAttachments}
              disabled={!canSend}
              title="Send message"
              aria-label="Send message"
              className={`${styles.sendBtn} ${
                canSend ? styles.sendBtnReady : styles.sendBtnDisabled
              }`.trim()}
            >
              <ArrowUp size={16} strokeWidth={2.4} />
            </button>
          )}
        </div>
      </div>

      {onSelectModel && (
        <div className={styles.metaToolbar}>
          <button
            type="button"
            onClick={() => {
              setIsModelMenuOpen((prev) => !prev);
              setIsPlusMenuOpen(false);
              closeMention();
            }}
            title={`Active chat model: ${effectiveModel}`}
            aria-label="Select chat model"
            className={`${styles.modelTriggerBtn} ${
              isModelMenuOpen ? styles.modelTriggerBtnOpen : ''
            }`.trim()}
          >
            <Cpu size={12} />
            <span className={styles.modelTriggerName}>
              {formatShortModelName(effectiveModel)}
            </span>
            <ChevronDown size={11} />
          </button>

          <span className={styles.metaHint}>
            Enter to send · Shift+Enter for newline
          </span>
        </div>
      )}
    </div>
  );
}
