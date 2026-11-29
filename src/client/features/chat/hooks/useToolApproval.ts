import { useState, useCallback } from 'react';
import { chatApi } from '../../../api';

export function useToolApproval(approvalId: string) {
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const submitDecision = useCallback(
    async (approved: boolean) => {
      setSubmitting(true);
      setErrorMsg('');
      try {
        await chatApi.resolveToolApproval(approvalId, approved);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Failed to submit approval decision'
        );
        setSubmitting(false);
      }
    },
    [approvalId]
  );

  return {
    submitting,
    errorMsg,
    submitDecision,
  };
}
