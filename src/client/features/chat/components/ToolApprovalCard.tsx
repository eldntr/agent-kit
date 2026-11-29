import React from 'react';
import { CheckCircle2, ShieldAlert, XCircle } from 'lucide-react';
import type { PendingToolApproval } from '../../../../shared';
import { Button } from '../../../ui';
import { useToolApproval } from '../hooks/useToolApproval';
import styles from './chat.module.css';

interface ToolApprovalCardProps {
  approval: PendingToolApproval;
}

export function ToolApprovalCard({ approval }: ToolApprovalCardProps) {
  const { submitting, errorMsg, submitDecision } = useToolApproval(
    approval.approval_id
  );

  let inputPreview = '';
  try {
    inputPreview = JSON.stringify(approval.input ?? {}, null, 2);
  } catch {
    inputPreview = String(approval.input ?? '');
  }
  if (inputPreview.length > 360) {
    inputPreview = `${inputPreview.slice(0, 357)}...`;
  }

  const isPending = approval.status === 'pending';
  const cardStateClass = isPending
    ? styles.approvalCardPending
    : approval.status === 'approved'
    ? styles.approvalCardApproved
    : styles.approvalCardRejected;

  const statusTextClass = isPending
    ? styles.approvalStatusPending
    : approval.status === 'approved'
    ? styles.approvalStatusApproved
    : styles.approvalStatusRejected;

  return (
    <div className={`${styles.approvalCard} ${cardStateClass}`}>
      <div className={styles.approvalHeader}>
        <div className={styles.approvalTitleGroup}>
          {isPending ? (
            <ShieldAlert size={15} className={styles.approvalIconPending} />
          ) : approval.status === 'approved' ? (
            <CheckCircle2 size={15} className={styles.approvalIconApproved} />
          ) : (
            <XCircle size={15} className={styles.approvalIconRejected} />
          )}
          <strong className={styles.approvalTitle}>
            Tool Approval: <code>{approval.tool}</code>
          </strong>
        </div>

        <span className={`${styles.approvalStatus} ${statusTextClass}`}>
          {approval.status}
        </span>
      </div>

      <pre className={styles.approvalPreview}>{inputPreview}</pre>

      {errorMsg && <div className={styles.approvalError}>{errorMsg}</div>}

      {isPending && (
        <div className={styles.approvalActions}>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={submitting}
            onClick={() => submitDecision(true)}
          >
            Approve
          </Button>
          <Button
            type="button"
            variant="danger"
            size="sm"
            disabled={submitting}
            onClick={() => submitDecision(false)}
          >
            Reject
          </Button>
        </div>
      )}

      {!isPending && approval.note && (
        <div className={styles.approvalNote}>{approval.note}</div>
      )}
    </div>
  );
}
