import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileJson,
} from 'lucide-react';
import { useCopyToClipboard } from '../../../hooks/useBrowserHooks';
import styles from './chat.module.css';

function formatPrimitiveValue(val: unknown): React.ReactNode {
  if (val === null) {
    return (
      <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>
        null
      </span>
    );
  }
  if (val === undefined) {
    return (
      <span style={{ color: 'var(--text-faint)', fontStyle: 'italic' }}>
        undefined
      </span>
    );
  }
  if (typeof val === 'boolean') {
    return (
      <span
        style={{
          color: val ? 'var(--accent-emerald-text)' : 'var(--accent-rose-text)',
          fontWeight: 600,
        }}
      >
        {String(val)}
      </span>
    );
  }
  if (typeof val === 'number') {
    return (
      <span style={{ color: 'var(--accent-info-text)', fontWeight: 600 }}>
        {val.toLocaleString()}
      </span>
    );
  }
  if (typeof val === 'string') {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(val)) {
      return <span style={{ color: 'var(--accent-amber-text)' }}>{val}</span>;
    }
    if (/^https?:\/\//i.test(val)) {
      return (
        <a
          href={val}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            color: 'var(--accent-info-text)',
            textDecoration: 'underline',
            wordBreak: 'break-all',
          }}
        >
          {val}
        </a>
      );
    }
    return (
      <span style={{ color: 'var(--text-primary)', wordBreak: 'break-word' }}>
        {val}
      </span>
    );
  }
  return <span style={{ color: 'var(--text-secondary)' }}>{String(val)}</span>;
}

function JsonNodeView({ data, depth = 0 }: { data: unknown; depth?: number }) {
  if (data === null || data === undefined || typeof data !== 'object') {
    return formatPrimitiveValue(data);
  }

  const nestedClass = depth > 0 ? styles.jsonNodeNested : '';

  if (Array.isArray(data)) {
    if (data.length === 0) {
      return <span style={{ color: 'var(--text-muted)' }}>[ ]</span>;
    }
    return (
      <div className={`${styles.jsonNodeList} ${nestedClass}`.trim()}>
        {data.map((item, idx) => (
          <div key={idx} className={depth === 0 ? styles.jsonArrayRow : undefined}>
            <span
              style={{
                color: 'var(--text-muted)',
                fontSize: '0.72rem',
                fontFamily: 'var(--font-mono)',
                marginRight: '6px',
                userSelect: 'none',
              }}
            >
              #{idx}
            </span>
            {typeof item === 'object' && item !== null ? (
              <div style={{ marginTop: '3px' }}>
                <JsonNodeView data={item} depth={depth + 1} />
              </div>
            ) : (
              formatPrimitiveValue(item)
            )}
          </div>
        ))}
      </div>
    );
  }

  const entries = Object.entries(data);
  if (entries.length === 0) {
    return <span style={{ color: 'var(--text-muted)' }}>{'{ }'}</span>;
  }

  return (
    <div className={`${styles.jsonNodeList} ${nestedClass}`.trim()}>
      {entries.map(([key, val]) => {
        const isNested = typeof val === 'object' && val !== null;
        return (
          <div
            key={key}
            className={`${styles.jsonKeyRow} ${
              isNested ? styles.jsonKeyRowNested : styles.jsonKeyRowInline
            }`}
          >
            <span className={styles.jsonKeyName}>{key}:</span>
            <div style={{ flex: 1, minWidth: 0, width: isNested ? '100%' : 'auto' }}>
              <JsonNodeView data={val} depth={depth + 1} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function getStatusLabel(data: unknown): string | null {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return null;
  }
  const record = data as Record<string, unknown>;
  const rawStatus =
    record.decision ?? record.verdict ?? record.status ?? record.type ?? record.action;
  if (typeof rawStatus !== 'string' || !rawStatus.trim()) return null;
  return rawStatus.trim().toUpperCase();
}

interface UniversalJsonCardProps {
  data: unknown;
  rawJson?: string;
  title?: string;
}

export default function UniversalJsonCard({
  data,
  rawJson,
  title,
}: UniversalJsonCardProps) {
  const { copiedKey, copy } = useCopyToClipboard(2000);
  const [viewMode, setViewMode] = useState<'formatted' | 'raw'>('formatted');
  const [isCollapsed, setIsCollapsed] = useState(false);

  const formattedJson = rawJson || JSON.stringify(data, null, 2);
  const isCopied = copiedKey === 'json';
  const statusLabel = getStatusLabel(data);

  const countLabel = Array.isArray(data)
    ? `${data.length} item${data.length === 1 ? '' : 's'}`
    : typeof data === 'object' && data !== null
    ? `${Object.keys(data).length} keys`
    : typeof data;

  const headerTitle = title || (statusLabel ? 'Structured Output' : 'JSON Output');

  return (
    <div className={styles.jsonCard}>
      <div className={styles.jsonHeader}>
        <div className={styles.jsonTitleGroup}>
          <FileJson size={15} style={{ color: 'var(--text-secondary)' }} />
          <span className={styles.jsonTitle}>{headerTitle}</span>
          <span className={styles.jsonCountBadge}>{countLabel}</span>
          {statusLabel && (
            <span
              className={styles.jsonStatusBadge}
              style={{
                background: 'var(--bg-canvas)',
                borderColor: 'var(--border-default)',
                color: 'var(--text-secondary)',
              }}
            >
              {statusLabel}
            </span>
          )}
        </div>

        <div className={styles.jsonControls}>
          <div className={styles.jsonViewSwitch}>
            <button
              type="button"
              onClick={() => setViewMode('formatted')}
              className={`${styles.jsonViewBtn} ${
                viewMode === 'formatted' ? styles.jsonViewBtnActive : ''
              }`.trim()}
            >
              Visual
            </button>
            <button
              type="button"
              onClick={() => setViewMode('raw')}
              className={`${styles.jsonViewBtn} ${
                viewMode === 'raw' ? styles.jsonViewBtnActive : ''
              }`.trim()}
            >
              Raw
            </button>
          </div>

          <button
            type="button"
            onClick={() => copy(formattedJson, 'json')}
            className={styles.actionBtn}
            style={{ borderColor: 'var(--border-default)' }}
          >
            {isCopied ? (
              <Check size={12} style={{ color: 'var(--accent-emerald-text)' }} />
            ) : (
              <Copy size={12} />
            )}
            <span>{isCopied ? 'Copied' : 'Copy'}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsCollapsed((prev) => !prev)}
            className={styles.actionBtn}
            title={isCollapsed ? 'Expand' : 'Collapse'}
          >
            {isCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </button>
        </div>
      </div>

      {!isCollapsed && (
        <div className={styles.jsonBody}>
          {viewMode === 'raw' ? (
            <pre className={styles.jsonRawPre}>{formattedJson}</pre>
          ) : (
            <div className={styles.jsonTreeBox}>
              <JsonNodeView data={data} depth={0} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
