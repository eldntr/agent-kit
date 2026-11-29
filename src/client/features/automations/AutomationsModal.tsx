import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Plus,
  Zap,
} from 'lucide-react';
import { useCopyToClipboard } from '../../hooks/useBrowserHooks';
import type {
  AutomationTriggerResult,
  ModelCatalogItem,
} from '../../../shared';
import {
  AlertBanner,
  Button,
  ConfirmDialog,
  EmptyState,
  FieldLabel,
  Input,
  Modal,
} from '../../ui';
import AutomationCard from './AutomationCard';
import AutomationForm from './AutomationForm';
import { useAutomations } from './useAutomations';
import styles from './automations.module.css';

function AutomationTestResult({
  result,
  onOpenSession,
}: {
  result: AutomationTriggerResult;
  onOpenSession?: (sessionId: string) => void;
}) {
  const isError = Boolean(result.error);

  return (
    <div
      className={`${styles.resultBox} ${
        isError ? styles.resultBoxErr : styles.resultBoxOk
      }`}
    >
      <div className={styles.resultHeader}>
        <div className={styles.resultTitleGroup}>
          {isError ? (
            <AlertCircle size={15} className={styles.iconRose} />
          ) : (
            <CheckCircle2 size={15} className={styles.iconEmerald} />
          )}
          <span
            className={`${styles.resultTitle} ${
              isError ? styles.runStatusErr : styles.runStatusOk
            }`}
          >
            {isError
              ? 'Execution Failed'
              : `Executed: ${result.automation || 'Automation'}`}
          </span>
        </div>

        {result.session_id && onOpenSession && (
          <Button
            variant="primary"
            size="sm"
            onClick={() => onOpenSession(result.session_id!)}
          >
            <span>Open Chat Session</span>
            <ExternalLink size={12} />
          </Button>
        )}
      </div>

      <pre className={styles.resultPre}>
        {JSON.stringify(result.result ?? result, null, 2)}
      </pre>
    </div>
  );
}

interface AutomationsModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeUserId?: string;
  availableModels?: ModelCatalogItem[];
  defaultModel?: string;
  onRefreshModels?: () => void;
  onSelectSession?: (sessionId: string) => void;
  onRefreshSessions?: () => void;
}

export default function AutomationsModal({
  isOpen,
  onClose,
  activeUserId = 'default',
  availableModels = [],
  defaultModel,
  onRefreshModels,
  onSelectSession,
  onRefreshSessions,
}: AutomationsModalProps) {
  const auto = useAutomations({ isOpen, activeUserId, onRefreshSessions });
  const { copiedKey, copy } = useCopyToClipboard(2000);

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        title="Automations & Webhook Triggers"
        subtitle="External webhook triggers & schedules with full session audit trail"
        icon={<Zap size={16} className={styles.iconAmber} />}
        size="lg"
        headerActions={
          auto.view === 'list' ? (
            <Button variant="primary" size="sm" onClick={auto.openCreate}>
              <Plus size={13} /> New Automation
            </Button>
          ) : undefined
        }
      >
        <AlertBanner variant="error" message={auto.errorMsg} />

        {auto.view === 'list' ? (
          <>
            {auto.automations.length === 0 && !auto.isLoading ? (
              <EmptyState
                icon={<Zap size={26} />}
                title="No automations configured"
                description="Create your first webhook endpoint or schedule for external apps and automated workflows."
                action={
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={auto.openCreate}
                  >
                    <Plus size={13} /> Create Automation
                  </Button>
                }
              />
            ) : (
              <>
                <div className={styles.testPromptBar}>
                  <FieldLabel className={styles.testPromptLabel}>
                    Test Run Payload Prompt
                  </FieldLabel>
                  <Input
                    type="text"
                    mono
                    value={auto.testPrompt}
                    onChange={(e) => auto.setTestPrompt(e.target.value)}
                    placeholder="Enter test prompt for manual run..."
                  />
                </div>

                <div className={styles.listStack}>
                  {auto.automations.map((item) => (
                    <AutomationCard
                      key={item.id}
                      automation={item}
                      activeUserId={activeUserId}
                      isTesting={auto.testingId === item.id}
                      copiedKey={copiedKey}
                      onCopy={copy}
                      onEdit={auto.openEdit}
                      onDelete={auto.setPendingDelete}
                      onRunTest={auto.runTest}
                    />
                  ))}
                </div>
              </>
            )}

            {auto.testResult && (
              <AutomationTestResult
                result={auto.testResult}
                onOpenSession={
                  onSelectSession
                    ? (sessionId) => {
                        onSelectSession(sessionId);
                        onClose();
                      }
                    : undefined
                }
              />
            )}
          </>
        ) : (
          <AutomationForm
            values={auto.formValues}
            availableModels={availableModels}
            defaultModel={defaultModel}
            isEditing={Boolean(auto.editingAuto)}
            isSubmitting={auto.isSubmitting}
            onChange={(patch) =>
              auto.setFormValues((prev) => ({ ...prev, ...patch }))
            }
            onRefreshModels={onRefreshModels}
            onCancel={() => auto.setView('list')}
            onSubmit={auto.saveForm}
          />
        )}
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(auto.pendingDelete)}
        title="Delete Automation"
        message={`Delete "${auto.pendingDelete?.name ?? ''}"? Existing webhook callers will stop working.`}
        confirmLabel="Delete"
        onConfirm={auto.confirmDelete}
        onCancel={() => auto.setPendingDelete(null)}
      />
    </>
  );
}
