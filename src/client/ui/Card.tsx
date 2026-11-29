import type React from 'react';
import styles from './ui.module.css';

export type CardVariant = 'surface' | 'elevated' | 'inset';
export type CardPadding = 'none' | 'sm' | 'md';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: CardVariant;
  padding?: CardPadding;
}

const VARIANT_CLASSES: Record<CardVariant, string> = {
  surface: styles.cardSurface,
  elevated: styles.cardElevated,
  inset: styles.cardInset,
};

const PADDING_CLASSES: Record<CardPadding, string> = {
  none: styles.cardPadNone,
  sm: styles.cardPadSm,
  md: styles.cardPadMd,
};

export function Card({
  variant = 'surface',
  padding = 'md',
  className = '',
  children,
  ...rest
}: CardProps) {
  return (
    <div
      className={`${styles.card} ${VARIANT_CLASSES[variant]} ${PADDING_CLASSES[padding]} ${className}`.trim()}
      {...rest}
    >
      {children}
    </div>
  );
}
