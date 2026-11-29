import type React from 'react';
import styles from './ui.module.css';

export type BadgeTone = 'neutral' | 'emerald' | 'amber' | 'rose' | 'info';
export type BadgeSize = 'sm' | 'md';

export interface BadgeProps {
  tone?: BadgeTone;
  size?: BadgeSize;
  mono?: boolean;
  children: React.ReactNode;
  title?: string;
  className?: string;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: styles.badgeNeutral,
  emerald: styles.badgeEmerald,
  amber: styles.badgeAmber,
  rose: styles.badgeRose,
  info: styles.badgeInfo,
};

const SIZE_CLASSES: Record<BadgeSize, string> = {
  sm: styles.badgeSm,
  md: styles.badgeMd,
};

export function Badge({
  tone = 'neutral',
  size = 'sm',
  mono = false,
  children,
  title,
  className = '',
}: BadgeProps) {
  return (
    <span
      title={title}
      className={`${styles.badge} ${TONE_CLASSES[tone]} ${SIZE_CLASSES[size]} ${
        mono ? styles.badgeMono : ''
      } ${className}`.trim()}
    >
      {children}
    </span>
  );
}
