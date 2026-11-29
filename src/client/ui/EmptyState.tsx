import React from 'react';
import styles from './ui.module.css';

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className = '',
}: EmptyStateProps) {
  return (
    <div className={`${styles.emptyState} ${className}`.trim()}>
      {icon && <div className={styles.emptyStateIcon}>{icon}</div>}
      <h4 className={styles.emptyStateTitle}>{title}</h4>
      {description && <p className={styles.emptyStateDesc}>{description}</p>}
      {action && <div className={styles.emptyStateAction}>{action}</div>}
    </div>
  );
}
