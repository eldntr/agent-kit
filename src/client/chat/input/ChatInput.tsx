import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUp, AtSign, ChevronDown, Cpu, Paperclip, Plus, Square, X } from 'lucide-react';
import type { ChatAttachment, ModelCatalogItem, SkillItem } from '../../../shared';
import { useClickOutside } from '../../useBrowserHooks';
import { DEFAULT_MODEL_ID, formatShortModelName } from '../../models/models';
import { useChatAttachments } from '../hooks/useChatAttachments';
import { MentionedSkillChips, QuickActionsMenu, SkillMentionPopover } from './ChatInputMenus';
import ModelSelectorPopover from './ModelSelectorPopover';
import { useSkillMention } from './useSkillMention';

interface ChatInputProps {
  onSend: (
    promptText?: string,
    attachments?: ChatAttachment[]
  ) => Promise<boolean> | boolean | void;
  onStop?: () => void;
  isLoading: boolean;
  hasPendingApproval?: boolean;
  availableSkills?: SkillItem[];
  onOpenSkills?: () => void;
  onOpenMCP?: () => void;
  selectedModel?: string;
  availableModels?: ModelCatalogItem[];
  onSelectModel?: (modelId: string) => void;
  onRefreshModels?: () => void;
}

export default function ChatInput({
  onSend,
  onStop,
  isLoading,
  hasPendingApproval = false,
  availableSkills = [],
  onOpenSkills,
  onOpenMCP,
  selectedModel = DEFAULT_MODEL_ID,
  availableModels = [],
  onSelectModel,
  onRefreshModels,
}: ChatInputProps) {
  const [input, setInput] = useState('');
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
    restoreAttachments,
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
  } = useSkillMention({ input, setInput, availableSkills, textareaRef });

  useEffect(() => {
    if (!textareaRef.current) return;
    textareaRef.current.style.height = 'auto';
    textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 180)}px`;
  }, [input]);

  const closeAllMenus = useCallback(() => {
    setIsPlusMenuOpen(false);
    setIsModelMenuOpen(false);
    closeMention();
  }, [closeMention]);

  useClickOutside(
    containerRef,
    isPlusMenuOpen || isModelMenuOpen || mentionState.isOpen,
    closeAllMenus,
    closeAllMenus
  );

  const handleSubmit = async () => {
    if (isLoading || hasPendingApproval) return;
    if (!input.trim() && attachments.length === 0) return;
    const text = input;
    const toSend = consumeAttachments();
    setInput('');
    const ok = await onSend(text, toSend);
    if (ok === false) {
      setInput(text);
      restoreAttachments(toSend);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionState.isOpen && filteredSkills.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((p) => (p + 1) % filteredSkills.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((p) => (p - 1 + filteredSkills.length) % filteredSkills.length);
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
      closeAllMenus();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      closeAllMenus();
      void handleSubmit();
    }
  };

  const canSend =
    (Boolean(input.trim()) || attachments.length > 0) && !isLoading && !hasPendingApproval;
  const effectiveModel = selectedModel.trim() || DEFAULT_MODEL_ID;
  const iconBtnCls =
    'flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer transition-colors';

  return (
    <div
      ref={containerRef}
      className="relative mx-auto flex w-full max-w-[780px] flex-col rounded-xl border border-zinc-800 bg-zinc-900 p-2 focus-within:border-zinc-600 transition-colors"
    >
      {mentionState.isOpen && (
        <SkillMentionPopover
          query={mentionState.query}
          skills={filteredSkills}
          selectedIndex={selectedIndex}
          onHoverIndex={setSelectedIndex}
          onSelectSkill={(s) => {
            selectSkillMention(s);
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
          onSelectSkill={(s) => {
            selectSkillMention(s);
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

      <MentionedSkillChips skills={mentionedSkills} onRemoveSkill={removeMentionedSkill} />

      {attachments.length > 0 && (
        <div className="mb-1.5 flex flex-wrap gap-1.5 px-1">
          {attachments.map((att, idx) => (
            <span
              key={`${att.name}-${idx}`}
              className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-300"
            >
              <span>{att.data_url ? '🖼' : '📄'}</span>
              <span className="max-w-36 truncate">{att.name}</span>
              <button
                type="button"
                onClick={() => removeAttachment(idx)}
                aria-label={`Remove ${att.name}`}
                className="text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                <X size={11} />
              </button>
            </span>
          ))}
        </div>
      )}

      {attachError && <div className="px-1 pb-1 text-xs text-rose-400">{attachError}</div>}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,.txt,.md,.csv,.json,.py,.js,.ts,.tsx,.yaml,.yml,.log"
        className="hidden"
        onChange={handleFilesSelected}
      />

      <div className="flex items-end gap-1.5">
        <button
          type="button"
          title="Quick skill & tooling menu"
          aria-label="Quick actions"
          onClick={() => {
            setIsPlusMenuOpen((p) => !p);
            setIsModelMenuOpen(false);
            closeMention();
          }}
          className={`${iconBtnCls} ${isPlusMenuOpen ? 'bg-zinc-800 text-zinc-100' : ''}`}
        >
          <Plus size={16} />
        </button>

        <textarea
          ref={textareaRef}
          rows={1}
          value={input}
          onChange={(e) => {
            const val = e.target.value;
            setInput(val);
            if (checkMentionTrigger(val, e.target.selectionStart ?? val.length)) {
              setIsPlusMenuOpen(false);
              setIsModelMenuOpen(false);
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder={
            hasPendingApproval
              ? 'Approve or reject the pending tool call above to continue...'
              : 'Ask anything, type "@" to invoke a skill, or attach files...'
          }
          className="max-h-44 flex-1 resize-none bg-transparent py-1 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none"
        />

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            title="Attach image or text file"
            aria-label="Attach file"
            onClick={() => fileInputRef.current?.click()}
            className={iconBtnCls}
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
            className={`${iconBtnCls} ${mentionState.isOpen ? 'bg-zinc-800 text-emerald-400' : ''}`}
          >
            <AtSign size={15} />
          </button>

          {isLoading && onStop ? (
            <button
              type="button"
              onClick={onStop}
              title="Stop generating"
              aria-label="Stop generating"
              className="flex h-7 w-7 items-center justify-center rounded-md bg-rose-500/20 text-rose-400 hover:bg-rose-500/30 cursor-pointer"
            >
              <Square size={12} fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSubmit}
              disabled={!canSend}
              title="Send message"
              aria-label="Send message"
              className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
                canSend
                  ? 'bg-zinc-100 text-zinc-950 hover:bg-white cursor-pointer'
                  : 'bg-zinc-800 text-zinc-600 cursor-not-allowed'
              }`}
            >
              <ArrowUp size={16} strokeWidth={2.4} />
            </button>
          )}
        </div>
      </div>

      {onSelectModel && (
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/70 pt-1.5 px-1">
          <button
            type="button"
            onClick={() => {
              setIsModelMenuOpen((p) => !p);
              setIsPlusMenuOpen(false);
              closeMention();
            }}
            title={`Active chat model: ${effectiveModel}`}
            aria-label="Select chat model"
            className={`inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-300 hover:border-zinc-700 cursor-pointer ${
              isModelMenuOpen ? 'border-zinc-600 text-zinc-100' : ''
            }`}
          >
            <Cpu size={12} />
            <span className="max-w-44 truncate">{formatShortModelName(effectiveModel)}</span>
            <ChevronDown size={11} />
          </button>

          <span className="font-mono text-[10px] text-zinc-500">
            {hasPendingApproval
              ? 'Pending tool approval — decide above to resume'
              : 'Enter to send · Shift+Enter for newline'}
          </span>
        </div>
      )}
    </div>
  );
}
