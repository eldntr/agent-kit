import React from 'react';
import {
  Code,
  ExternalLink,
  RotateCcw,
  Save,
  Server,
  ShieldCheck,
  Thermometer,
} from 'lucide-react';
import type {
  ApprovalMode,
  McpServerStatusEntry,
  ModelCatalogItem,
} from '../../../shared';
import { Button, FieldLabel, Input, Select, Textarea } from '../../ui';
import ModelPickerField from '../models/ModelPickerField';
import styles from './settings.module.css';

interface ModelSettingsTabProps {
  modelId: string;
  availableModels: ModelCatalogItem[];
  temperature: number;
  approvalMode: ApprovalMode;
  fallbackModelsText: string;
  activeUserId: string;
  onModelChange: (model: string) => void;
  onRefreshModels?: () => void;
  onTemperatureChange: (temp: number) => void;
  onApprovalModeChange: (mode: ApprovalMode) => void;
  onFallbackModelsTextChange: (value: string) => void;
}

export function ModelSettingsTab({
  modelId,
  availableModels,
  temperature,
  approvalMode,
  fallbackModelsText,
  activeUserId,
  onModelChange,
  onRefreshModels,
  onTemperatureChange,
  onApprovalModeChange,
  onFallbackModelsTextChange,
}: ModelSettingsTabProps) {
  return (
    <div className={styles.sectionStack}>
      <ModelPickerField
        label="Default LLM Model"
        value={modelId}
        models={availableModels}
        onChange={onModelChange}
        onRefreshModels={onRefreshModels}
      />

      <div>
        <FieldLabel>Fallback Models (Comma-separated, optional)</FieldLabel>
        <Input
          type="text"
          mono
          value={fallbackModelsText}
          onChange={(e) => onFallbackModelsTextChange(e.target.value)}
          placeholder="e.g. openai/gpt-4o-mini, anthropic/claude-3.5-haiku"
        />
        <p className={styles.helperText}>
          Automatically tried in order if the primary model rate-limits or fails.
        </p>
      </div>

      <div className={styles.sliderCard}>
        <div className={styles.sliderHeader}>
          <div className={styles.cardTitleGroup}>
            <Thermometer size={15} className={styles.cardTitleIcon} />
            <span className={styles.cardTitleText}>Temperature</span>
          </div>
          <span className={styles.tempValue}>{temperature}</span>
        </div>

        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={temperature}
          onChange={(e) => onTemperatureChange(parseFloat(e.target.value))}
          className={styles.rangeInput}
        />

        <div className={styles.sliderLegend}>
          <span>0.0 (Deterministic)</span>
          <span>0.3 (Default)</span>
          <span>1.0 (Creative)</span>
        </div>
      </div>

      <div className={styles.sliderCard}>
        <div className={styles.sliderHeader}>
          <div className={styles.cardTitleGroup}>
            <ShieldCheck size={15} className={styles.cardTitleIcon} />
            <span className={styles.cardTitleText}>
              Tool Execution Approval (Human-in-the-Loop)
            </span>
          </div>
        </div>

        <Select
          value={approvalMode}
          onChange={(e) => onApprovalModeChange(e.target.value as ApprovalMode)}
        >
          <option value="side_effects">
            Side-Effect Tools (Recommended — confirm Linux/Python sandbox &amp; mutations)
          </option>
          <option value="off">
            Off (Autonomous — run all tools without asking)
          </option>
          <option value="all">
            Every Tool Call (Strict manual confirmation)
          </option>
        </Select>

        <p className={styles.helperText}>
          Applies to interactive chats for <code>@{activeUserId}</code>.
          Automations have their own independent toggle (off by default).
        </p>
      </div>

      <div className={styles.infoBox}>
        Sets default model, failover list, temperature, and HITL gate for
        workspace <code>@{activeUserId}</code>.
      </div>
    </div>
  );
}

interface PromptSettingsTabProps {
  systemPrompt: string;
  customRules: string;
  isLoadingPrompt: boolean;
  canReset: boolean;
  onSystemPromptChange: (val: string) => void;
  onCustomRulesChange: (val: string) => void;
  onResetPrompt: () => void;
  onSavePromptToDb: () => void;
}

export function PromptSettingsTab({
  systemPrompt,
  customRules,
  isLoadingPrompt,
  canReset,
  onSystemPromptChange,
  onCustomRulesChange,
  onResetPrompt,
  onSavePromptToDb,
}: PromptSettingsTabProps) {
  return (
    <div className={styles.sectionStack}>
      <div>
        <div className={styles.promptHeaderRow}>
          <FieldLabel className={styles.promptLabel}>
            Base System Prompt (MongoDB: prompts/system_prompt)
          </FieldLabel>
          <div className={styles.promptActions}>
            <Button
              variant="secondary"
              size="sm"
              disabled={!canReset}
              onClick={onResetPrompt}
              title="Reset to saved database prompt"
            >
              <RotateCcw size={11} /> Reset
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={!systemPrompt.trim()}
              onClick={onSavePromptToDb}
              title="Persist prompt changes to MongoDB"
            >
              <Save size={11} /> Save to DB
            </Button>
          </div>
        </div>

        <Textarea
          rows={8}
          mono
          value={systemPrompt}
          onChange={(e) => onSystemPromptChange(e.target.value)}
          placeholder={
            isLoadingPrompt
              ? 'Loading base system prompt from MongoDB...'
              : 'Enter system prompt...'
          }
        />
      </div>

      <div>
        <FieldLabel>Additional User Directives / Custom Rules</FieldLabel>
        <Textarea
          rows={4}
          value={customRules}
          onChange={(e) => onCustomRulesChange(e.target.value)}
          placeholder={
            'Example:\n- Summarize key evidence before giving a final answer\n- Keep explanations concise unless deep detail is requested'
          }
        />
        <p className={styles.helperText}>
          Appended automatically to the end of the system prompt on each request.
        </p>
      </div>
    </div>
  );
}

interface McpEcosystemTabProps {
  servers: Record<string, McpServerStatusEntry>;
  onOpenMcpHub: () => void;
}

export function McpEcosystemTab({
  servers,
  onOpenMcpHub,
}: McpEcosystemTabProps) {
  const entries = Object.entries(servers);

  return (
    <div className={styles.sectionStack}>
      <div className={styles.promptHeaderRow}>
        <span className={styles.ecosystemHeading}>
          Registered System MCP Servers ({entries.length})
        </span>
        <Button variant="secondary" size="sm" onClick={onOpenMcpHub}>
          <span>Open MCP Hub</span>
          <ExternalLink size={12} />
        </Button>
      </div>

      <div className={styles.listStack}>
        {entries.map(([name, conf]) => (
          <div key={name} className={styles.serverRow}>
            <div className={styles.serverMeta}>
              <Server size={15} className={styles.cardTitleIcon} />
              <div className={styles.serverTitleWrap}>
                <div className={styles.serverTitle}>
                  {name.replace(/_/g, ' ')}
                </div>
                <div className={styles.serverUrl}>{conf.url}</div>
              </div>
            </div>
            <span className={styles.statusOnline}>
              <span className={styles.statusDot} />
              {conf.transport?.toUpperCase() || 'SSE'}
            </span>
          </div>
        ))}
      </div>

      <div className={styles.serverRow}>
        <div className={styles.serverMeta}>
          <Code size={15} className={styles.cardTitleIconAmber} />
          <div>
            <div className={styles.serverTitle}>Linux Container Sandbox</div>
            <div className={styles.serverUrl}>
              Isolated remote Linux container per account (bash &amp; Python)
            </div>
          </div>
        </div>
        <span className={styles.statusOnline}>
          <span className={styles.statusDot} />
          Isolated Container
        </span>
      </div>
    </div>
  );
}
