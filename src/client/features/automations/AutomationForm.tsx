import React from 'react';
import type {
  AutomationFormValues,
  AutomationOutputMode,
  ModelCatalogItem,
} from '../../../shared';
import { Button, FieldLabel, Input, Select, Textarea } from '../../ui';
import ModelPickerField from '../models/ModelPickerField';
import styles from './automations.module.css';

interface AutomationFormProps {
  values: AutomationFormValues;
  availableModels: ModelCatalogItem[];
  defaultModel?: string;
  isEditing: boolean;
  isSubmitting: boolean;
  onChange: (patch: Partial<AutomationFormValues>) => void;
  onRefreshModels?: () => void;
  onCancel: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export default function AutomationForm({
  values,
  availableModels,
  defaultModel,
  isEditing,
  isSubmitting,
  onChange,
  onRefreshModels,
  onCancel,
  onSubmit,
}: AutomationFormProps) {
  return (
    <form onSubmit={onSubmit} className={styles.listStack}>
      <div>
        <FieldLabel>Automation Name *</FieldLabel>
        <Input
          type="text"
          required
          value={values.name}
          onChange={(e) => {
            const name = e.target.value;
            const patch: Partial<AutomationFormValues> = { name };
            if (!isEditing) {
              patch.slug = name
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/(^-|-$)/g, '');
            }
            onChange(patch);
          }}
          placeholder="e.g. Signal Decision or Breakout Scanner"
        />
      </div>

      <div>
        <FieldLabel>
          Trigger Slug (/api/v1/automations/[slug]/trigger) *
        </FieldLabel>
        <Input
          type="text"
          mono
          required
          value={values.slug}
          onChange={(e) =>
            onChange({
              slug: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''),
            })
          }
          placeholder="e.g. signal-decision"
        />
      </div>

      <div>
        <FieldLabel>Description</FieldLabel>
        <Textarea
          rows={2}
          value={values.description}
          onChange={(e) => onChange({ description: e.target.value })}
          placeholder="Brief description of this webhook or alert..."
        />
      </div>

      <ModelPickerField
        label="LLM Model (Optional — Default Fallback)"
        value={values.model}
        models={availableModels}
        allowEmptyDefault
        defaultModelId={defaultModel}
        onChange={(model) => onChange({ model })}
        onRefreshModels={onRefreshModels}
      />

      <div className={styles.gridRow}>
        <div>
          <FieldLabel>HTTP Response Format (Output Mode)</FieldLabel>
          <Select
            value={values.output_mode}
            onChange={(e) =>
              onChange({ output_mode: e.target.value as AutomationOutputMode })
            }
          >
            <option value="json">
              JSON Structured (Structured payload for downstream apps)
            </option>
            <option value="full">
              Full Narrative &amp; Report (Complete analysis output)
            </option>
          </Select>
        </div>

        <div>
          <FieldLabel>Temperature (0.0 – 1.5)</FieldLabel>
          <Input
            type="number"
            mono
            min={0}
            max={1.5}
            step={0.05}
            value={values.temperature}
            onChange={(e) => {
              const parsed = parseFloat(e.target.value);
              onChange({
                temperature: Number.isFinite(parsed)
                  ? Math.max(0, Math.min(1.5, parsed))
                  : 0.2,
              });
            }}
          />
        </div>
      </div>

      <div>
        <FieldLabel>Custom Rules (Optional)</FieldLabel>
        <Textarea
          rows={3}
          value={values.custom_rules}
          onChange={(e) => onChange({ custom_rules: e.target.value })}
          placeholder="Specific constraints (e.g. Always cite evidence sources and return structured JSON)..."
        />
      </div>

      <div className={styles.gridRow}>
        <div>
          <FieldLabel>Cron Schedule (Optional, 5-field UTC/local)</FieldLabel>
          <Input
            type="text"
            mono
            value={values.schedule_cron}
            onChange={(e) => onChange({ schedule_cron: e.target.value })}
            placeholder="e.g. */30 * * * *"
          />
        </div>

        <div>
          <FieldLabel>Scheduled Prompt (Optional)</FieldLabel>
          <Input
            type="text"
            value={values.schedule_prompt}
            onChange={(e) => onChange({ schedule_prompt: e.target.value })}
            placeholder="Prompt run automatically on schedule..."
          />
        </div>
      </div>

      <label className={styles.checkboxCard}>
        <input
          type="checkbox"
          checked={values.require_approval}
          onChange={(e) => onChange({ require_approval: e.target.checked })}
          className={styles.checkboxInput}
        />
        <div>
          <div className={styles.checkboxTitle}>
            Require Human-in-the-Loop Approval for Side-Effect Tools
          </div>
          <div className={styles.checkboxDesc}>
            Disabled by default so webhooks and scheduled cron jobs run
            unattended without waiting for manual clicks.
          </div>
        </div>
      </label>

      <div className={styles.formActions}>
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={isSubmitting}>
          {isSubmitting
            ? 'Saving...'
            : isEditing
            ? 'Save Changes'
            : 'Create Automation'}
        </Button>
      </div>
    </form>
  );
}
