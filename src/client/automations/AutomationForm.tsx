import type React from 'react';
import type { AutomationFormValues, AutomationOutputMode, ModelCatalogItem } from '../../shared';
import { Button, FieldLabel, Input, Select, Textarea } from '../ui';
import ModelPickerField from '../models/ModelPickerField';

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
}: {
  values: AutomationFormValues;
  availableModels: ModelCatalogItem[];
  defaultModel?: string;
  isEditing: boolean;
  isSubmitting: boolean;
  onChange: (patch: Partial<AutomationFormValues>) => void;
  onRefreshModels?: () => void;
  onCancel: () => void;
  onSubmit: (e: React.FormEvent) => void;
}) {
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div>
        <FieldLabel>Automation Name *</FieldLabel>
        <Input
          required
          value={values.name}
          onChange={(e) => {
            const name = e.target.value;
            onChange({
              name,
              ...(!isEditing
                ? {
                    slug: name
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, '-')
                      .replace(/(^-|-$)/g, ''),
                  }
                : {}),
            });
          }}
          placeholder="e.g. Signal Decision or Breakout Scanner"
        />
      </div>

      <div>
        <FieldLabel>Trigger Slug (/api/v1/automations/[slug]/trigger) *</FieldLabel>
        <Input
          mono
          required
          value={values.slug}
          onChange={(e) =>
            onChange({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '') })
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

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <FieldLabel>HTTP Response Format (Output Mode)</FieldLabel>
          <Select
            value={values.output_mode}
            onChange={(e) => onChange({ output_mode: e.target.value as AutomationOutputMode })}
          >
            <option value="json">JSON Structured (Structured payload for downstream apps)</option>
            <option value="full">Full Narrative &amp; Report (Complete analysis output)</option>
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
              const p = parseFloat(e.target.value);
              onChange({ temperature: Number.isFinite(p) ? Math.max(0, Math.min(1.5, p)) : 0.2 });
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

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <FieldLabel>Cron Schedule (Optional, 5-field UTC/local)</FieldLabel>
          <Input
            mono
            value={values.schedule_cron}
            onChange={(e) => onChange({ schedule_cron: e.target.value })}
            placeholder="e.g. */30 * * * *"
          />
        </div>
        <div>
          <FieldLabel>Scheduled Prompt (Optional)</FieldLabel>
          <Input
            value={values.schedule_prompt}
            onChange={(e) => onChange({ schedule_prompt: e.target.value })}
            placeholder="Prompt run automatically on schedule..."
          />
        </div>
      </div>

      <label className="flex items-start gap-2.5 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 cursor-pointer">
        <input
          type="checkbox"
          checked={values.require_approval}
          onChange={(e) => onChange({ require_approval: e.target.checked })}
          className="mt-0.5"
        />
        <div className="text-xs">
          <div className="font-semibold text-zinc-200">
            Require Human-in-the-Loop Approval for Side-Effect Tools
          </div>
          <div className="text-[11px] text-zinc-500">
            Disabled by default so webhooks and scheduled cron jobs run unattended.
          </div>
        </div>
      </label>

      <div className="flex justify-end gap-2 pt-1">
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={isSubmitting}>
          {isSubmitting ? 'Saving...' : isEditing ? 'Save Changes' : 'Create Automation'}
        </Button>
      </div>
    </form>
  );
}
