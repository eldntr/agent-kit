import React from 'react';
import { AtSign, BookOpen, Cpu, Plus, Sparkles, X } from 'lucide-react';
import type { SkillItem } from '../../../../shared';
import styles from './chat-input.module.css';

interface MentionedSkillChipsProps {
  skills: SkillItem[];
  onRemoveSkill: (skillName: string) => void;
}

export function MentionedSkillChips({
  skills,
  onRemoveSkill,
}: MentionedSkillChipsProps) {
  if (skills.length === 0) return null;

  return (
    <div className={styles.chipsRow}>
      {skills.map((skill) => (
        <span key={skill.name} className={styles.skillChip}>
          <Sparkles size={11} />
          <code>@{skill.name}</code>
          <span className={styles.chipTitle}>• {skill.title}</span>
          <button
            type="button"
            onClick={() => onRemoveSkill(skill.name)}
            title={`Remove @${skill.name}`}
            aria-label={`Remove @${skill.name}`}
            className={styles.chipRemoveBtn}
          >
            <X size={11} />
          </button>
        </span>
      ))}
    </div>
  );
}

interface QuickActionsMenuProps {
  skills: SkillItem[];
  onSelectSkill: (skill: SkillItem) => void;
  onTriggerAtSign: () => void;
  onOpenSkills?: () => void;
  onOpenMCP?: () => void;
}

export function QuickActionsMenu({
  skills,
  onSelectSkill,
  onTriggerAtSign,
  onOpenSkills,
  onOpenMCP,
}: QuickActionsMenuProps) {
  return (
    <div className={`${styles.popover} ${styles.plusPopover}`}>
      <div className={styles.menuSectionLabel}>Quick Skill (@)</div>

      {skills.slice(0, 5).map((skill) => (
        <button
          key={skill.id || skill.name}
          type="button"
          onClick={() => onSelectSkill(skill)}
          className={styles.menuItemBtn}
        >
          <Sparkles
            size={13}
            style={{ color: 'var(--accent-emerald-text)', flexShrink: 0 }}
          />
          <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <span
              style={{
                fontWeight: 600,
                fontFamily: 'var(--font-mono)',
                color: 'var(--accent-emerald-text)',
                fontSize: '0.73rem',
              }}
            >
              @{skill.name}
            </span>
            <span
              style={{
                fontSize: '0.68rem',
                color: 'var(--text-muted)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {skill.title}
            </span>
          </div>
        </button>
      ))}

      <button
        type="button"
        onClick={onTriggerAtSign}
        className={styles.menuItemBtn}
        style={{ color: 'var(--accent-info-text)' }}
      >
        <AtSign size={14} /> Browse all skills...
      </button>

      <div className={styles.menuDivider} />

      {onOpenSkills && (
        <button
          type="button"
          onClick={onOpenSkills}
          className={styles.menuItemBtn}
        >
          <BookOpen size={14} style={{ color: 'var(--accent-emerald-text)' }} />
          <span>Skill Hub &amp; Studio</span>
        </button>
      )}

      {onOpenMCP && (
        <button
          type="button"
          onClick={onOpenMCP}
          className={styles.menuItemBtn}
        >
          <Cpu size={14} style={{ color: 'var(--text-secondary)' }} />
          <span>Manage MCP Connectors</span>
        </button>
      )}
    </div>
  );
}

interface SkillMentionPopoverProps {
  query: string;
  skills: SkillItem[];
  selectedIndex: number;
  onHoverIndex: (index: number) => void;
  onSelectSkill: (skill: SkillItem) => void;
  onOpenSkills?: () => void;
}

export function SkillMentionPopover({
  query,
  skills,
  selectedIndex,
  onHoverIndex,
  onSelectSkill,
  onOpenSkills,
}: SkillMentionPopoverProps) {
  return (
    <div className={`${styles.popover} ${styles.mentionPopover}`}>
      <div className={styles.popoverHeader}>
        <span className={styles.popoverTitle}>
          <AtSign size={12} /> Invoke Skill SOP {query ? `("${query}")` : ''}
        </span>
        <span className={styles.popoverHint}>Up/Down • Enter</span>
      </div>

      <div className={styles.mentionList}>
        {skills.length === 0 ? (
          <div className={styles.mentionEmpty}>
            No skill matches <code>@{query}</code>
          </div>
        ) : (
          skills.map((skill, idx) => {
            const isSelected = idx === selectedIndex;
            return (
              <button
                key={skill.id || skill.name}
                type="button"
                onClick={() => onSelectSkill(skill)}
                onMouseEnter={() => onHoverIndex(idx)}
                className={`${styles.mentionItem} ${
                  isSelected ? styles.mentionItemActive : ''
                }`.trim()}
              >
                <div className={styles.mentionItemTop}>
                  <code className={styles.mentionSlug}>@{skill.name}</code>
                  <span className={styles.mentionName}>{skill.title}</span>
                  <span className={styles.mentionCatBadge}>
                    {skill.category || 'general'}
                  </span>
                </div>
                {skill.description && (
                  <span className={styles.mentionDesc}>{skill.description}</span>
                )}
              </button>
            );
          })
        )}
      </div>

      {onOpenSkills && (
        <button
          type="button"
          onClick={onOpenSkills}
          className={styles.popoverFooterBtn}
        >
          <Plus size={13} /> Open Skill Hub
        </button>
      )}
    </div>
  );
}
