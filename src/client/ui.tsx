import React, { useEffect, useId } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export function AgentLogo({ size = 22, className = '' }: { size?: number; className?: string }) {
  const uid = useId();
  const clipId = `agent-logo-${uid}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          <rect x="2" y="2" width="24" height="24" rx="5" />
        </clipPath>
      </defs>
      <rect
        x="2"
        y="2"
        width="24"
        height="24"
        rx="5"
        fill="#111114"
        stroke="#27272a"
        strokeWidth="1.25"
      />
      <g clipPath={`url(#${clipId})`}>
        <path
          d="M14.8 9.5H11.5C10.1 9.5 9 10.6 9 12V16C9 17.4 10.1 18.5 11.5 18.5H17C18.1 18.5 19 17.6 19 16.5V14.2H14.5"
          stroke="#f4f4f5"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="18.8" cy="9.6" r="1.6" fill="#10b981" />
      </g>
    </svg>
  );
}

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'icon';

const BTN_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-zinc-100 text-zinc-950 border-zinc-100 hover:bg-white hover:border-white',
  secondary: 'bg-zinc-900 text-zinc-100 border-zinc-800 hover:bg-zinc-800 hover:border-zinc-700',
  ghost: 'bg-transparent text-zinc-400 border-transparent hover:bg-zinc-800 hover:text-zinc-100',
  danger:
    'bg-rose-500/10 text-rose-400 border-rose-500/30 hover:bg-rose-500/20 hover:border-rose-500/45',
};

const BTN_SIZES: Record<ButtonSize, string> = {
  sm: 'h-7 px-2.5 text-xs',
  md: 'h-8 px-3 text-[13px]',
  icon: 'h-7 w-7 p-0 justify-center',
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function Button({
  type = 'button',
  variant = 'secondary',
  size = 'md',
  className = '',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-1.5 rounded-md border font-medium whitespace-nowrap cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${BTN_VARIANTS[variant]} ${BTN_SIZES[size]} ${className}`.trim()}
      {...rest}
    >
      {children}
    </button>
  );
}

export type BadgeTone = 'neutral' | 'emerald' | 'amber' | 'rose' | 'info';

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: 'bg-zinc-900 border-zinc-800 text-zinc-400',
  emerald: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400',
  amber: 'bg-amber-500/10 border-amber-500/30 text-amber-400',
  rose: 'bg-rose-500/10 border-rose-500/30 text-rose-400',
  info: 'bg-sky-500/10 border-sky-500/25 text-sky-400',
};

export interface BadgeProps {
  tone?: BadgeTone;
  size?: 'sm' | 'md';
  mono?: boolean;
  children: React.ReactNode;
  title?: string;
  className?: string;
}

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
      className={`inline-flex items-center gap-1 rounded border font-semibold leading-snug ${BADGE_TONES[tone]} ${
        size === 'md' ? 'px-2 py-0.5 text-[11px]' : 'px-1.5 py-0.5 text-[10px]'
      } ${mono ? 'font-mono' : ''} ${className}`.trim()}
    >
      {children}
    </span>
  );
}

export type AlertVariant = 'error' | 'success' | 'info';

const ALERT_CFG: Record<
  AlertVariant,
  { cls: string; Icon: typeof AlertCircle; role: 'alert' | 'status' }
> = {
  error: {
    cls: 'bg-rose-500/10 border-rose-500/30 text-rose-400',
    Icon: AlertCircle,
    role: 'alert',
  },
  success: {
    cls: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400',
    Icon: CheckCircle2,
    role: 'status',
  },
  info: { cls: 'bg-sky-500/10 border-sky-500/25 text-sky-400', Icon: Info, role: 'status' },
};

export function AlertBanner({ variant, message }: { variant: AlertVariant; message: string }) {
  if (!message) return null;
  const { cls, Icon, role } = ALERT_CFG[variant];
  return (
    <div
      role={role}
      className={`flex items-start gap-2 rounded-md border px-3 py-2 text-xs leading-relaxed ${cls}`}
    >
      <Icon size={15} className="mt-0.5 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

export function FieldLabel({
  className = '',
  children,
  ...rest
}: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      className={`block mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-400 ${className}`.trim()}
      {...rest}
    >
      {children}
    </label>
  );
}

const INPUT_BASE =
  'w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2 text-[13px] text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-zinc-600 transition-colors';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  mono?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input(
  { mono = false, className = '', ...rest },
  ref
) {
  return (
    <input
      ref={ref}
      className={`${INPUT_BASE} ${mono ? 'font-mono' : ''} ${className}`.trim()}
      {...rest}
    />
  );
});

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  mono?: boolean;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { mono = false, className = '', ...rest },
  ref
) {
  return (
    <textarea
      ref={ref}
      className={`${INPUT_BASE} leading-relaxed resize-y ${mono ? 'font-mono text-xs' : ''} ${className}`.trim()}
      {...rest}
    />
  );
});

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  mono?: boolean;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { mono = false, className = '', children, ...rest },
  ref
) {
  return (
    <select
      ref={ref}
      className={`${INPUT_BASE} ${mono ? 'font-mono' : ''} ${className}`.trim()}
      {...rest}
    >
      {children}
    </select>
  );
});

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  headerActions?: React.ReactNode;
  subHeader?: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg';
  children: React.ReactNode;
}

const MODAL_WIDTHS = { sm: 'max-w-md', md: 'max-w-2xl', lg: 'max-w-4xl' };

export function Modal({
  isOpen,
  onClose,
  title,
  subtitle,
  icon,
  headerActions,
  subHeader,
  footer,
  size = 'md',
  children,
}: ModalProps) {
  const titleId = useId();

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-xl border border-zinc-800 bg-[#111114] shadow-2xl ${MODAL_WIDTHS[size]}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-zinc-800 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {icon && (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-zinc-800 bg-zinc-900 text-zinc-200">
                {icon}
              </div>
            )}
            <div className="min-w-0">
              <h2 id={titleId} className="truncate text-sm font-semibold text-zinc-100">
                {title}
              </h2>
              {subtitle && <p className="truncate text-xs text-zinc-400">{subtitle}</p>}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {headerActions}
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close dialog">
              <X size={16} />
            </Button>
          </div>
        </div>

        {subHeader}

        <div className="flex-1 overflow-y-auto p-4 space-y-4">{children}</div>

        {footer && (
          <div className="flex items-center justify-end gap-2 border-t border-zinc-800 bg-zinc-950/60 px-4 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export interface TabOption<T extends string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
}

export function Tabs<T extends string>({
  items,
  activeId,
  onChange,
  rightSlot,
}: {
  items: ReadonlyArray<TabOption<T>>;
  activeId: T;
  onChange: (id: T) => void;
  rightSlot?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-950/50 px-4 py-2">
      <div className="flex flex-wrap items-center gap-1" role="tablist">
        {items.map((tab) => {
          const active = tab.id === activeId;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                active
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>
      {rightSlot && <div className="flex items-center gap-2">{rightSlot}</div>}
    </div>
  );
}

export function ConfirmDialog({
  isOpen,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = true,
  onConfirm,
  onCancel,
}: {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!isOpen) return null;
  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        className="w-full max-w-sm rounded-xl border border-zinc-800 bg-[#111114] p-4 shadow-2xl"
      >
        <h3 className="text-sm font-semibold text-zinc-100">{title}</h3>
        <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{message}</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button variant={destructive ? 'danger' : 'primary'} size="sm" onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className = '',
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 bg-zinc-950/40 px-6 py-10 text-center ${className}`.trim()}
    >
      {icon && <div className="mb-3 text-zinc-500">{icon}</div>}
      <h4 className="text-sm font-semibold text-zinc-100">{title}</h4>
      {description && <p className="mt-1 max-w-sm text-xs text-zinc-400">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
