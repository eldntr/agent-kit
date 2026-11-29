import React from 'react';
import {
  Check,
  Clock,
  Code2,
  Copy,
  Cpu,
  Edit2,
  History,
  Play,
  Shield,
  Trash2,
} from 'lucide-react';
import type { AutomationItem } from '../../../shared';
import { Badge, Button } from '../../ui';
import { formatShortModelName } from '../models/models';
import { useAutomationRuns } from './useAutomationRuns';
import styles from './automations.module.css';

function getFullTriggerUrl(slug: string): string {
  if (typeof window !== 'undefined') {
    return `${window.location.origin}/api/v1/automations/${slug}/trigger`;
  }
  return `http://localhost:3000/api/v1/automations/${slug}/trigger`;
}

function getCurlSnippet(slug: string, userId: string): string {
  const url = getFullTriggerUrl(slug);
  return `curl -X POST "${url}" \\
  -H "Content-Type: application/json" \\
  -H "X-User-ID: ${userId}" \\
  -d '{"prompt": "Analyze the incoming event payload and summarize key findings."}'`;
}

interface AutomationCardProps {
  automation: AutomationItem;
  activeUserId: string;
  isTesting: boolean;
  copiedKey: string | null;
  onCopy: (text: string, key: string) => void;
  onEdit: (automation: AutomationItem) => void;
  onDelete: (automation: AutomationItem) => void;
  onRunTest: (automation: AutomationItem) => void;
}

export default function AutomationCard({
  automation,
  activeUserId,
  isTesting,
  copiedKey,
  onCopy,
  onEdit,
  onDelete,
  onRunTest,
}: AutomationCardProps) {
  const triggerUrl = getFullTriggerUrl(automation.slug);
  const curlSnippet = getCurlSnippet(automation.slug, activeUserId);
  const urlCopied = copiedKey === `url-${automation.id}`;
  const curlCopied = copiedKey === `curl-${automation.id}`;

  const { runsOpen, runsLoading, runsError, runs, toggleRuns } =
    useAutomationRuns(automation.id);

  return (
    <div className={styles.card}>
      <div className={styles.cardTop}>
        <div className={styles.cardInfo}>
          <div className={styles.titleRow}>
            <h4 className={styles.cardTitle}>{automation.name}</h4>
            <Badge
              tone={automation.is_active ? 'emerald' : 'rose'}
              mono
            >
              {automation.is_active ? 'Active' : 'Inactive'}
            </Badge>
            <Badge tone="info" mono>
              {automation.output_mode?.toUpperCase() || 'JSON'}
            </Badge>
            <Badge
              tone="info"
              mono
              title={
                automation.require_approval
                  ? 'Human-in-the-Loop approval required for side-effect tools'
                  : 'Autonomous execution (HITL disabled)'
              }
            >
              <Shield size={10} />
              {automation.require_approval ? 'HITL: On' : 'HITL: Off'}
            </Badge>
            {automation.schedule_cron && (
              <Badge
                tone="info"
                mono
                title={`Scheduled cron: ${automation.schedule_cron}`}
              >
                <Clock size={10} />
                {automation.schedule_cron}
              </Badge>
            )}
            <Badge
              tone="neutral"
              mono
              title={automation.model || 'Default workspace model'}
            >
              <Cpu size={10} />
              {formatShortModelName(automation.model)}
            </Badge>
          </div>
          <p className={styles.cardDesc}>
            {automation.description || 'No description'}
          </p>
        </div>

        <div className={styles.actionGroup}>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onEdit(automation)}
            title="Edit automation"
          >
            <Edit2 size={12} /> Edit
          </Button>
          <Button
            variant="danger"
            size="icon"
            onClick={() => onDelete(automation)}
            title="Delete automation"
            aria-label="Delete automation"
          >
            <Trash2 size={13} />
          </Button>
        </div>
      </div>

      <div className={styles.endpointBox}>
        <div className={styles.endpointLeft}>
          <span className={styles.methodTag}>POST</span>
          <span className={styles.endpointUrl} title={triggerUrl}>
            {triggerUrl}
          </span>
        </div>

        <div className={styles.actionGroup}>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onCopy(triggerUrl, `url-${automation.id}`)}
          >
            {urlCopied ? (
              <Check size={12} className={styles.iconEmerald} />
            ) : (
              <Copy size={12} />
            )}
            <span>{urlCopied ? 'Copied' : 'Copy URL'}</span>
          </Button>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => onCopy(curlSnippet, `curl-${automation.id}`)}
            title="Copy cURL snippet"
          >
            {curlCopied ? (
              <Check size={12} className={styles.iconEmerald} />
            ) : (
              <Code2 size={12} />
            )}
            <span>cURL</span>
          </Button>
        </div>
      </div>

      <div className={styles.cardStatsBar}>
        <div className={styles.statsGroup}>
          <span>
            Runs:{' '}
            <strong className={styles.statStrong}>
              {automation.execution_count || 0}x
            </strong>
          </span>
          {automation.last_executed_at && (
            <span>
              Last:{' '}
              <strong className={styles.statStrong}>
                {new Date(automation.last_executed_at).toLocaleTimeString()}
              </strong>
            </span>
          )}
        </div>

        <div className={styles.actionGroup}>
          <Button
            variant="secondary"
            size="sm"
            onClick={toggleRuns}
            title="View execution audit history"
          >
            <History size={11} />
            <span>{runsOpen ? 'Hide Runs' : 'Runs'}</span>
          </Button>

          <Button
            variant="secondary"
            size="sm"
            disabled={isTesting}
            onClick={() => onRunTest(automation)}
          >
            <Play
              size={11}
              fill={isTesting ? 'none' : 'currentColor'}
              className={styles.iconAmber}
            />
            <span>{isTesting ? 'Running...' : 'Test Run'}</span>
          </Button>
        </div>
      </div>

      {runsOpen && (
        <div className={styles.runsPanel}>
          {runsLoading ? (
            <div className={styles.runsLoading}>Loading run history...</div>
          ) : runsError ? (
            <div className={styles.runsError}>{runsError}</div>
          ) : runs.length === 0 ? (
            <div className={styles.runsLoading}>No recorded runs yet.</div>
          ) : (
            <div className={styles.runsList}>
              {runs.map((run) => (
                <div key={run.id} className={styles.runRow}>
                  <div className={styles.runLeft}>
                    <Badge tone="info" mono>
                      {run.trigger_source}
                    </Badge>
                    <strong
                      className={
                        run.status === 'error'
                          ? styles.runStatusErr
                          : run.status === 'skipped'
                          ? styles.runStatusSkipped
                          : styles.runStatusOk
                      }
                    >
                      {run.status.toUpperCase()}
                    </strong>
                    {run.decision && <code>[{run.decision}]</code>}
                    <span className={styles.runPreview}>
                      {run.prompt_preview.slice(0, 60)}
                    </span>
                  </div>
                  <div className={styles.runMeta}>
                    {run.duration_ms}ms
                    {run.usage
                      ? ` · ${run.usage.total_tokens.toLocaleString()} tok`
                      : ''}
                    {` · ${new Date(run.created_at).toLocaleTimeString()}`}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
