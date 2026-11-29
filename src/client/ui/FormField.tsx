import React from 'react';
import styles from './ui.module.css';

export interface FieldLabelProps extends React.LabelHTMLAttributes<HTMLLabelElement> {
  children: React.ReactNode;
}

export function FieldLabel({ className = '', children, ...rest }: FieldLabelProps) {
  return (
    <label className={`${styles.fieldLabel} ${className}`.trim()} {...rest}>
      {children}
    </label>
  );
}

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  mono?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  function Input({ mono = false, className = '', ...rest }, ref) {
    return (
      <input
        ref={ref}
        className={`${styles.fieldInput} ${
          mono ? styles.fieldInputMono : ''
        } ${className}`.trim()}
        {...rest}
      />
    );
  }
);

export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  mono?: boolean;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  function Textarea({ mono = false, className = '', ...rest }, ref) {
    return (
      <textarea
        ref={ref}
        className={`${styles.fieldTextarea} ${
          mono ? styles.fieldTextareaMono : ''
        } ${className}`.trim()}
        {...rest}
      />
    );
  }
);

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  mono?: boolean;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  function Select({ mono = false, className = '', children, ...rest }, ref) {
    return (
      <select
        ref={ref}
        className={`${styles.fieldSelect} ${
          mono ? styles.fieldSelectMono : ''
        } ${className}`.trim()}
        {...rest}
      >
        {children}
      </select>
    );
  }
);

export interface FormFieldProps {
  label?: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  className?: string;
  children: React.ReactNode;
}

export function FormField({
  label,
  htmlFor,
  hint,
  error,
  className = '',
  children,
}: FormFieldProps) {
  return (
    <div className={`${styles.formField} ${className}`.trim()}>
      {label && <FieldLabel htmlFor={htmlFor}>{label}</FieldLabel>}
      {children}
      {error ? (
        <span className={styles.fieldError}>{error}</span>
      ) : hint ? (
        <span className={styles.fieldHint}>{hint}</span>
      ) : null}
    </div>
  );
}
