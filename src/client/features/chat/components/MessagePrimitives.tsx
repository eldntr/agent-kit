import React, { useState } from 'react';
import {
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Copy,
  Download,
  ExternalLink,
  FileText,
  ListTodo,
  Loader2,
  RotateCcw,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  TrendingUp,
} from 'lucide-react';
import { useAppBranding } from '../../../context/AppBrandingContext';
import { useCopyToClipboard } from '../../../hooks/useBrowserHooks';
import type {
  AttachedFile,
  ChatAttachment,
  TodoItem,
} from '../../../../shared';
import styles from './chat.module.css';

interface UserMessageBubbleProps {
  content: string;
  attachments?: ChatAttachment[];
}

export function UserMessageBubble({
  content,
  attachments,
}: UserMessageBubbleProps) {
  return (
    <div className={styles.userRow}>
      <div className={styles.userBubble}>
        <div>{content}</div>
        {attachments && attachments.length > 0 && (
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '6px',
              marginTop: '8px',
            }}
          >
            {attachments.map((att, idx) =>
              att.data_url ? (
                <img
                  key={`${att.name}-${idx}`}
                  src={att.data_url}
                  alt={att.name}
                  style={{
                    maxWidth: '140px',
                    maxHeight: '100px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-default)',
                    objectFit: 'cover',
                  }}
                />
              ) : (
                <span
                  key={`${att.name}-${idx}`}
                  style={{
                    fontSize: '0.7rem',
                    fontFamily: 'var(--font-mono)',
                    padding: '2px 6px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-canvas)',
                    border: '1px solid var(--border-default)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  📄 {att.name}
                </span>
              )
            )}
          </div>
        )}
      </div>
    </div>
  );
}

interface ChartDisplayCardProps {
  chartUrl: string;
  title?: string;
}

export function ChartDisplayCard({
  chartUrl,
  title = 'Quantitative Chart',
}: ChartDisplayCardProps) {
  const branding = useAppBranding();

  return (
    <div className={styles.chartCard}>
      <div className={styles.chartHeader}>
        <div className={styles.chartTitleGroup}>
          <div className={styles.chartIcon}>
            <TrendingUp size={13} />
          </div>
          <span className={styles.chartTitle}>{title}</span>
        </div>

        <div className={styles.chartActions}>
          <span className={styles.chartBadge}>
            <span className={styles.chartBadgeDot} />
            Chart
          </span>
          <a
            href={chartUrl}
            target="_blank"
            rel="noopener noreferrer"
            title="Open full resolution image in new tab"
            className={styles.chartFullLink}
          >
            <span>Open</span>
            <ExternalLink size={11} />
          </a>
        </div>
      </div>

      <div className={styles.chartImageWrap}>
        <img src={chartUrl} alt={title} className={styles.chartImage} />
      </div>

      <div className={styles.chartFooter}>
        <span>Generated via Python Sandbox</span>
        <span>{branding.sandboxLabel}</span>
      </div>
    </div>
  );
}

interface FileAttachmentListProps {
  files: AttachedFile[];
}

function getTypeAccentColor(type: AttachedFile['type']): string {
  if (type === 'csv') return 'var(--accent-emerald-text)';
  if (type === 'json') return 'var(--accent-amber-text)';
  return 'var(--accent-info-text)';
}

export function FileAttachmentList({ files }: FileAttachmentListProps) {
  if (files.length === 0) return null;

  return (
    <div className={styles.fileList}>
      {files.map((file) => {
        const accent = getTypeAccentColor(file.type);
        return (
          <div key={file.name} className={styles.fileCard}>
            <div className={styles.fileMeta}>
              <div className={styles.fileIconBox} style={{ color: accent }}>
                <FileText size={15} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div className={styles.fileName} title={file.name}>
                  {file.name}
                </div>
                <div className={styles.fileSub}>
                  Session Artifact • MongoDB &amp; Sandbox Cache
                </div>
              </div>
            </div>

            <div className={styles.fileActions}>
              <span className={styles.fileTypeBadge} style={{ color: accent }}>
                {file.type}
              </span>
              <a
                href={file.url}
                download={file.name}
                target="_blank"
                rel="noopener noreferrer"
                title={`Download ${file.name}`}
                className={styles.fileDownloadLink}
              >
                <Download size={12} />
                <span>Download</span>
              </a>
            </div>
          </div>
        );
      })}
    </div>
  );
}

interface MessageActionBarProps {
  content: string;
  onRegenerate?: () => void;
}

export function MessageActionBar({
  content,
  onRegenerate,
}: MessageActionBarProps) {
  const { copiedKey, copy } = useCopyToClipboard(2000);
  const [feedback, setFeedback] = useState<'up' | 'down' | null>(null);
  const isCopied = copiedKey === 'message';

  return (
    <div className={styles.actionBar}>
      <button
        type="button"
        onClick={() => copy(content, 'message')}
        title="Copy response"
        className={`${styles.actionBtn} ${
          isCopied ? styles.actionBtnPositive : ''
        }`.trim()}
      >
        {isCopied ? <Check size={14} /> : <Copy size={14} />}
        {isCopied && <span>Copied</span>}
      </button>

      <button
        type="button"
        onClick={() => setFeedback((prev) => (prev === 'up' ? null : 'up'))}
        title="Good response"
        className={`${styles.actionBtn} ${
          feedback === 'up' ? styles.actionBtnInfo : ''
        }`.trim()}
      >
        <ThumbsUp size={14} />
      </button>

      <button
        type="button"
        onClick={() => setFeedback((prev) => (prev === 'down' ? null : 'down'))}
        title="Poor response"
        className={`${styles.actionBtn} ${
          feedback === 'down' ? styles.actionBtnNegative : ''
        }`.trim()}
      >
        <ThumbsDown size={14} />
      </button>

      {onRegenerate && (
        <button
          type="button"
          onClick={onRegenerate}
          title="Regenerate response"
          className={styles.actionBtn}
        >
          <RotateCcw size={14} />
        </button>
      )}
    </div>
  );
}

interface ThinkingBoxProps {
  content?: string;
  isLive?: boolean;
}

export function ThinkingBox({
  content = '',
  isLive = false,
}: ThinkingBoxProps) {
  const [manualOpen, setManualOpen] = useState<boolean | null>(null);
  const isOpen = manualOpen ?? isLive;

  if (!content.trim()) return null;

  return (
    <div className={styles.thinkingCard}>
      <button
        type="button"
        onClick={() => setManualOpen(!isOpen)}
        aria-expanded={isOpen}
        className={styles.thinkingBtn}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
          {isLive ? (
            <Sparkles size={14} className="animate-spin" />
          ) : (
            <Brain size={14} />
          )}
          <span>{isLive ? 'Thinking (Live)...' : 'Thought Process'}</span>
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            color: 'var(--text-muted)',
            fontSize: '0.7rem',
          }}
        >
          <span>{isOpen ? 'Collapse' : 'Expand'}</span>
          {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </div>
      </button>

      {isOpen && <div className={styles.thinkingBody}>{content}</div>}
    </div>
  );
}

interface TodoListCardProps {
  todos?: TodoItem[];
}

export function TodoListCard({ todos = [] }: TodoListCardProps) {
  if (!todos || todos.length === 0) return null;

  const completedCount = todos.filter((t) => t?.status === 'completed').length;
  const totalCount = todos.length;
  const progressPct = Math.round((completedCount / totalCount) * 100);
  const allComplete = completedCount === totalCount;

  return (
    <div className={styles.todoCard}>
      <div className={styles.todoHeader}>
        <div className={styles.todoTitleGroup}>
          <ListTodo size={14} style={{ color: 'var(--text-secondary)' }} />
          <span>Session Plan</span>
        </div>
        <span
          className={styles.todoProgressText}
          style={{
            color: allComplete
              ? 'var(--accent-emerald-text)'
              : 'var(--text-secondary)',
          }}
        >
          {completedCount}/{totalCount} ({progressPct}%)
        </span>
      </div>

      <div className={styles.todoTrack}>
        <div
          className={styles.todoFill}
          style={{
            width: `${progressPct}%`,
            background: allComplete
              ? 'var(--accent-emerald)'
              : 'var(--text-primary)',
          }}
        />
      </div>

      <div className={styles.todoItems}>
        {todos.map((item, idx) => {
          const status = item?.status || 'pending';
          const isDone = status === 'completed';
          const isRunning = status === 'in_progress';
          const label =
            typeof item === 'string'
              ? item
              : item?.task ||
                item?.title ||
                item?.content ||
                item?.name ||
                item?.description ||
                `Step ${idx + 1}`;

          return (
            <div
              key={item?.id ?? idx}
              className={`${styles.todoItem} ${
                isRunning
                  ? styles.todoItemRunning
                  : isDone
                  ? styles.todoItemDone
                  : ''
              }`.trim()}
            >
              {isDone ? (
                <CheckCircle2
                  size={14}
                  style={{ color: 'var(--accent-emerald-text)', flexShrink: 0 }}
                />
              ) : isRunning ? (
                <Loader2
                  size={14}
                  className="animate-spin"
                  style={{ color: 'var(--accent-amber-text)', flexShrink: 0 }}
                />
              ) : (
                <Circle
                  size={14}
                  style={{ color: 'var(--text-muted)', flexShrink: 0 }}
                />
              )}
              <span style={{ flex: 1, minWidth: 0, wordBreak: 'break-word' }}>
                {label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
