import React from 'react';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import styles from './ui.module.css';

export type AlertVariant = 'error' | 'success' | 'info';

export interface AlertBannerProps {
  variant: AlertVariant;
  message: string;
}

const VARIANT_CONFIG: Record<
  AlertVariant,
  { className: string; Icon: typeof AlertCircle; role: 'alert' | 'status' }
> = {
  error: { className: styles.alertError, Icon: AlertCircle, role: 'alert' },
  success: { className: styles.alertSuccess, Icon: CheckCircle2, role: 'status' },
  info: { className: styles.alertInfo, Icon: Info, role: 'status' },
};

export function AlertBanner({ variant, message }: AlertBannerProps) {
  if (!message) return null;

  const { className, Icon, role } = VARIANT_CONFIG[variant];

  return (
    <div role={role} className={`${styles.alert} ${className}`}>
      <Icon size={15} className={styles.alertIcon} />
      <span>{message}</span>
    </div>
  );
}
