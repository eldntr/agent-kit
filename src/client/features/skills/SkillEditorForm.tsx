import React from 'react';
import { Button, uiStyles } from '../../ui';
import type { SkillFormValues } from '../../../shared';
import styles from './skills.module.css';

interface SkillEditorFormProps {
  values: SkillFormValues;
  isEditing: boolean;
  isSubmitting: boolean;
  onChange: (patch: Partial<SkillFormValues>) => void;
  onCancel: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export default function SkillEditorForm({
  values,
  isEditing,
  isSubmitting,
  onChange,
  onCancel,
  onSubmit,
}: SkillEditorFormProps) {
  return (
    <form onSubmit={onSubmit} className={styles.listStack}>
      <div className={styles.formGrid3}>
        <div>
          <label className={uiStyles.fieldLabel}>Skill Title *</label>
          <input
            type="text"
            required
            placeholder="e.g. Scalping Momentum SOP"
            value={values.title}
            onChange={(e) => {
              const title = e.target.value;
              const patch: Partial<SkillFormValues> = { title };
              if (!isEditing && !values.name) {
                patch.name = title.toLowerCase().replace(/[^a-z0-9]+/g, '_');
              }
              onChange(patch);
            }}
            className={uiStyles.fieldInput}
          />
        </div>

        <div>
          <label className={uiStyles.fieldLabel}>Slug ID *</label>
          <input
            type="text"
            required
            placeholder="scalping_momentum"
            value={values.name}
            disabled={isEditing}
            onChange={(e) => onChange({ name: e.target.value })}
            className={`${uiStyles.fieldInput} ${uiStyles.fieldInputMono}`}
          />
        </div>

        <div>
          <label className={uiStyles.fieldLabel}>Category</label>
          <select
            value={values.category}
            onChange={(e) => onChange({ category: e.target.value })}
            className={uiStyles.fieldSelect}
          >
            <option value="trading">Trading &amp; Signals</option>
            <option value="research">Market Research</option>
            <option value="coding">Python &amp; Data</option>
            <option value="general">General</option>
          </select>
        </div>
      </div>

      <div>
        <label className={uiStyles.fieldLabel}>Short Description</label>
        <input
          type="text"
          placeholder="Describe when and why the agent should invoke this SOP..."
          value={values.description}
          onChange={(e) => onChange({ description: e.target.value })}
          className={uiStyles.fieldInput}
        />
      </div>

      <div>
        <label className={uiStyles.fieldLabel}>
          Auto-Trigger Keywords (comma-separated)
        </label>
        <input
          type="text"
          placeholder="scalp, momentum, 15m, breakout"
          value={values.triggers}
          onChange={(e) => onChange({ triggers: e.target.value })}
          className={`${uiStyles.fieldInput} ${uiStyles.fieldInputMono}`}
        />
      </div>

      <div>
        <label className={uiStyles.fieldLabel}>
          SOP Workflow Instructions (Markdown) *
        </label>
        <textarea
          rows={10}
          required
          value={values.content}
          onChange={(e) => onChange({ content: e.target.value })}
          className={`${uiStyles.fieldTextarea} ${uiStyles.fieldTextareaMono}`}
        />
      </div>

      <div className={styles.formFooterRow}>
        <label className={styles.checkboxLabel}>
          <input
            type="checkbox"
            checked={values.is_public}
            onChange={(e) => onChange({ is_public: e.target.checked })}
          />
          <span>Publish to Public Skill Hub</span>
        </label>

        <div style={{ display: 'flex', gap: '8px' }}>
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={isSubmitting}>
            {isSubmitting
              ? 'Saving...'
              : isEditing
              ? 'Save Changes'
              : 'Save Skill'}
          </Button>
        </div>
      </div>
    </form>
  );
}
