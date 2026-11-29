import React, { useState } from 'react';
import {
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  Sparkles,
} from 'lucide-react';
import type { ToolTraceItem } from '../../../../shared';
import { ToolTraceCard } from './ToolTraceCard';
import styles from './chat.module.css';

function getStepSummaryTitle(tools: ToolTraceItem[], customTitle = ''): string {
  if (customTitle) return customTitle;
  if (!tools || tools.length === 0) return 'Thinking & analyzing...';

  const names = tools.map((t) => t.tool).filter(Boolean);
  if (names.length === 0) {
    return `Executing ${tools.length} tool${tools.length > 1 ? 's' : ''}`;
  }
  if (names.length === 1) {
    return `Executing ${names[0]}`;
  }
  return `Executing ${names.slice(0, 2).join(', ')}${
    names.length > 2 ? ` +${names.length - 2} more` : ''
  }`;
}

interface ReasoningStepCardProps {
  title?: string;
  thought?: string;
  tools?: ToolTraceItem[];
  isRunning?: boolean;
}

export function ReasoningStepCard({
  title = '',
  thought = '',
  tools = [],
  isRunning = false,
}: ReasoningStepCardProps) {
  const [manualOpen, setManualOpen] = useState<boolean | null>(null);
  const isOpen = manualOpen ?? isRunning;

  const summaryTitle = getStepSummaryTitle(tools, title);
  const completedTools = tools.filter(
    (t) => t.status === 'done' || Boolean(t.output)
  ).length;

  return (
    <div
      className={`${styles.reasoningCard} ${
        isRunning ? styles.reasoningCardRunning : ''
      }`.trim()}
    >
      <button
        type="button"
        onClick={() => setManualOpen(!isOpen)}
        aria-expanded={isOpen}
        className={styles.reasoningToggle}
      >
        <div className={styles.reasoningLeft}>
          {isRunning ? (
            <Loader2
              size={14}
              className={`animate-spin ${styles.reasoningIconAmber}`}
            />
          ) : (
            <CheckCircle2 size={14} className={styles.reasoningIconEmerald} />
          )}
          <Brain size={13} className={styles.reasoningIconBrain} />
          <span className={styles.reasoningTitle}>{summaryTitle}</span>
        </div>

        <div className={styles.reasoningRight}>
          {tools.length > 0 && (
            <span className={styles.reasoningCountPill}>
              {isRunning
                ? `${completedTools}/${tools.length} running`
                : `${tools.length} step${tools.length > 1 ? 's' : ''}`}
            </span>
          )}
          {isOpen ? (
            <ChevronDown size={14} className={styles.toolChevronMuted} />
          ) : (
            <ChevronRight size={14} className={styles.toolChevronMuted} />
          )}
        </div>
      </button>

      {isOpen && (
        <div className={styles.reasoningBody}>
          {thought.trim() && (
            <div className={styles.thoughtExcerpt}>
              <div className={styles.thoughtExcerptLabel}>
                <Sparkles size={11} /> Stage Reasoning
              </div>
              {thought.trim()}
            </div>
          )}

          {tools.length > 0 && (
            <div className={styles.toolTraceList}>
              {tools.map((t, idx) => (
                <ToolTraceCard
                  key={t.id || idx}
                  toolName={t.tool}
                  input={t.input}
                  output={t.output}
                  isRunning={t.status === 'running' && isRunning}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
