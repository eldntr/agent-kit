import React from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  Globe,
  Lock,
  Trash2,
} from 'lucide-react';
import { Button } from '../../ui';
import type { SkillItem } from '../../../shared';
import styles from './skills.module.css';

interface SkillCardProps {
  skill: SkillItem;
  isActive: boolean;
  isExpanded: boolean;
  isMyTab: boolean;
  activeUserId: string;
  onToggleActive: (skillName: string) => void;
  onToggleExpand: (skillId: string) => void;
  onCustomize: (skill: SkillItem) => void;
  onEdit: (skill: SkillItem) => void;
  onDelete: (skill: SkillItem) => void;
}

export default function SkillCard({
  skill,
  isActive,
  isExpanded,
  isMyTab,
  activeUserId,
  onToggleActive,
  onToggleExpand,
  onCustomize,
  onEdit,
  onDelete,
}: SkillCardProps) {
  const isOwner = skill.user_id === activeUserId && !skill.is_system;

  return (
    <div className={`${styles.card} ${isActive ? styles.cardActive : ''}`.trim()}>
      <div className={styles.cardTop}>
        <div style={{ minWidth: 0, flex: '1 1 260px' }}>
          <div className={styles.cardTitleRow}>
            <span className={styles.cardTitle}>{skill.title}</span>
            <span className={styles.slugBadge}>{skill.name}</span>

            {skill.is_system ? (
              <span className={styles.scopeBadge}>Official Hub</span>
            ) : skill.is_public ? (
              <span className={`${styles.scopeBadge} ${styles.scopePublic}`}>
                <Globe size={10} /> Public (@{skill.user_id})
              </span>
            ) : (
              <span className={`${styles.scopeBadge} ${styles.scopePrivate}`}>
                <Lock size={10} /> Private (@{skill.user_id})
              </span>
            )}
          </div>

          {skill.description && (
            <p className={styles.cardDesc}>{skill.description}</p>
          )}
        </div>

        <div className={styles.cardActions}>
          <Button
            variant={isActive ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => onToggleActive(skill.name)}
          >
            <CheckCircle2 size={13} />
            <span>{isActive ? 'Active' : 'Enable'}</span>
          </Button>

          {!isOwner && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onCustomize(skill)}
              title="Fork and customize for your account"
            >
              <Copy size={12} />
              <span>Fork</span>
            </Button>
          )}

          {(isOwner || isMyTab) && !skill.is_system && (
            <>
              <Button
                variant="secondary"
                size="icon"
                onClick={() => onEdit(skill)}
                title="Edit skill"
                aria-label="Edit skill"
              >
                <Edit3 size={13} />
              </Button>
              <Button
                variant="danger"
                size="icon"
                onClick={() => onDelete(skill)}
                title="Delete skill"
                aria-label="Delete skill"
              >
                <Trash2 size={13} />
              </Button>
            </>
          )}
        </div>
      </div>

      <div className={styles.cardFooter}>
        <div className={styles.triggersRow}>
          <span className={styles.triggerLabel}>Triggers:</span>
          {(skill.triggers || []).slice(0, 6).map((trig, idx) => (
            <span key={idx} className={styles.triggerChip}>
              {trig}
            </span>
          ))}
          {(skill.triggers || []).length > 6 && (
            <span className={styles.triggerLabel}>
              +{skill.triggers.length - 6} more
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => onToggleExpand(skill.id)}
          className={styles.expandBtn}
        >
          <span>{isExpanded ? 'Hide SOP' : 'View SOP'}</span>
          {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>
      </div>

      {isExpanded && <pre className={styles.sopPreview}>{skill.content}</pre>}
    </div>
  );
}
