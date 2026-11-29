import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Terminal,
} from 'lucide-react';
import { useAppBranding } from '../../../context/AppBrandingContext';
import styles from './chat.module.css';

function parseObject(val: unknown): Record<string, unknown> | null {
  if (!val) return null;
  if (typeof val === 'object') return val as Record<string, unknown>;
  if (typeof val === 'string') {
    try {
      const parsed: unknown = JSON.parse(val);
      return typeof parsed === 'object' && parsed !== null
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
  return null;
}

function formatJson(val: unknown): string {
  if (!val) return 'None';
  if (typeof val === 'string') {
    try {
      const parsed: unknown = JSON.parse(val);
      return JSON.stringify(parsed, null, 2);
    } catch {
      return val;
    }
  }
  return JSON.stringify(val, null, 2);
}

interface ToolTraceCardProps {
  toolName?: string;
  input: unknown;
  output: unknown;
  isRunning?: boolean;
}

export function ToolTraceCard({
  toolName = '',
  input,
  output,
  isRunning = false,
}: ToolTraceCardProps) {
  const branding = useAppBranding();
  const parsedInput = parseObject(input);
  const parsedOutput = parseObject(output);
  const commandInput =
    typeof parsedInput?.command === 'string'
      ? parsedInput.command
      : typeof parsedInput?.code === 'string'
      ? parsedInput.code
      : null;
  const commandLabel =
    typeof parsedInput?.command === 'string' ? 'Command' : 'Code';
  const [isOpen, setIsOpen] = useState(Boolean(commandInput));

  const rawOutputStr =
    typeof output === 'string' ? output : JSON.stringify(output || '');
  const chartMatch = rawOutputStr.match(
    /(?:\/api\/v1\/sessions\/[a-zA-Z0-9_%-]+\/files\/[a-zA-Z0-9_\-.]+\.png(?:\?[^\s)"'`\]]+)?|\/charts\/(?:[a-zA-Z0-9_-]+\/)?[a-zA-Z0-9_\-.]+\.png)/i
  );
  const chartUrl = chartMatch ? chartMatch[0] : null;
  const rawHasError =
    rawOutputStr.includes('[Exit code:') ||
    rawOutputStr.includes('Execution timed out');

  return (
    <div className={styles.toolCard}>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className={styles.toolHeaderBtn}
      >
        <div className={styles.toolHeaderLeft}>
          <div className={`${styles.toolIconWrap} ${styles.toolIconMuted}`}>
            <Terminal size={13} />
          </div>
          <span className={styles.toolName}>{toolName}</span>
        </div>

        <div className={styles.toolHeaderRight}>
          {isRunning ? (
            <span className={`${styles.toolStatusInline} ${styles.toolStatusRunning}`}>
              <Clock size={12} className="animate-spin" /> Running
            </span>
          ) : (
            <span className={`${styles.toolStatusInline} ${styles.toolStatusDone}`}>
              <CheckCircle2 size={12} /> Done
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
        <div className={styles.toolBody}>
          {commandInput ? (
            <>
              <div className={styles.toolSectionLabel}>{commandLabel}</div>
              <pre className={styles.toolPre}>{commandInput}</pre>
              {parsedOutput ? (
                <div>
                  <div
                    className={`${styles.toolSectionLabel} ${
                      parsedOutput.success === false
                        ? styles.toolLabelError
                        : styles.toolLabelSuccess
                    }`}
                  >
                    Execution Output{' '}
                    {parsedOutput.duration_ms
                      ? `(${String(parsedOutput.duration_ms)} ms)`
                      : ''}
                  </div>
                  <pre
                    className={`${styles.toolPre} ${
                      parsedOutput.success === false
                        ? styles.toolPreError
                        : styles.toolPreSuccess
                    }`}
                  >
                    {[
                      typeof parsedOutput.stdout === 'string'
                        ? parsedOutput.stdout.trim()
                        : '',
                      parsedOutput.result
                        ? `Result: ${String(parsedOutput.result)}`
                        : '',
                      typeof parsedOutput.error === 'string'
                        ? parsedOutput.error
                        : '',
                    ]
                      .filter(Boolean)
                      .join('\n') || '(No output)'}
                  </pre>
                </div>
              ) : (
                Boolean(rawOutputStr.trim()) && (
                  <div>
                    <div
                      className={`${styles.toolSectionLabel} ${
                        rawHasError ? styles.toolLabelError : styles.toolLabelSuccess
                      }`}
                    >
                      Execution Output
                    </div>
                    <pre
                      className={`${styles.toolPre} ${
                        rawHasError ? styles.toolPreError : styles.toolPreSuccess
                      }`}
                    >
                      {rawOutputStr.trim()}
                    </pre>
                  </div>
                )
              )}
            </>
          ) : (
            <>
              <div className={styles.toolSectionLabel}>Input</div>
              <pre className={styles.toolPre}>{formatJson(input)}</pre>

              {Boolean(output) && (
                <div>
                  <div className={`${styles.toolSectionLabel} ${styles.toolLabelSuccess}`}>
                    Output
                  </div>
                  <pre className={`${styles.toolPre} ${styles.toolPreSuccess}`}>
                    {formatJson(output)}
                  </pre>
                </div>
              )}
            </>
          )}

          {chartUrl && (
            <div className={styles.toolChartSection}>
              <div className={styles.toolSectionLabel}>Chart Output</div>
              <img
                src={chartUrl}
                alt={branding.chartAlt}
                className={styles.toolChartImg}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
