import React from 'react';
import { Eye, EyeOff, Lock, LogIn, Mail, User, UserPlus } from 'lucide-react';
import type { UserProfile } from '../../../shared';
import {
  AlertBanner,
  Button,
  FieldLabel,
  Input,
  Modal,
  Tabs,
  type TabOption,
} from '../../ui';
import { useAuthForm, type AuthMode } from './useAuthForm';
import styles from './auth.module.css';

export type { AuthMode };

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMode?: AuthMode;
  onAuthSuccess: (user: UserProfile) => void;
}

const AUTH_TABS: ReadonlyArray<TabOption<AuthMode>> = [
  { id: 'login', label: 'Log In', icon: <LogIn size={13} /> },
  { id: 'register', label: 'Register', icon: <UserPlus size={13} /> },
];

export default function AuthModal({
  isOpen,
  onClose,
  initialMode = 'login',
  onAuthSuccess,
}: AuthModalProps) {
  const form = useAuthForm({ initialMode, onAuthSuccess, onClose });

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        form.mode === 'login'
          ? `Sign in to ${form.brandingName}`
          : 'Register Account'
      }
      subtitle="Multi-User Workspace & Private Sessions"
      icon={form.mode === 'login' ? <LogIn size={16} /> : <UserPlus size={16} />}
      size="sm"
      subHeader={
        <Tabs
          items={AUTH_TABS}
          activeId={form.mode}
          onChange={form.switchMode}
        />
      }
    >
      <form onSubmit={form.handleSubmit} className={styles.form}>
        <AlertBanner variant="error" message={form.errorMsg} />
        <AlertBanner variant="success" message={form.successMsg} />

        <div>
          <FieldLabel>Username</FieldLabel>
          <div className={styles.inputWrap}>
            <span className={styles.inputPrefixAt}>@</span>
            <Input
              type="text"
              mono
              required
              autoFocus
              value={form.username}
              onChange={(e) => form.setUsername(e.target.value.toLowerCase())}
              placeholder="trader_alpha"
              className={styles.inputWithPrefix}
            />
          </div>
        </div>

        {form.mode === 'register' && (
          <>
            <div>
              <FieldLabel>Display Name</FieldLabel>
              <div className={styles.inputWrap}>
                <User size={14} className={styles.inputIconLeft} />
                <Input
                  type="text"
                  value={form.name}
                  onChange={(e) => form.setName(e.target.value)}
                  placeholder="Alpha Trader"
                  className={styles.inputWithIcon}
                />
              </div>
            </div>

            <div>
              <FieldLabel>Email (Optional)</FieldLabel>
              <div className={styles.inputWrap}>
                <Mail size={14} className={styles.inputIconLeft} />
                <Input
                  type="email"
                  value={form.email}
                  onChange={(e) => form.setEmail(e.target.value)}
                  placeholder="user@example.com"
                  className={styles.inputWithIcon}
                />
              </div>
            </div>
          </>
        )}

        <div>
          <FieldLabel>Password</FieldLabel>
          <div className={styles.inputWrap}>
            <Lock size={14} className={styles.inputIconLeft} />
            <Input
              type={form.showPassword ? 'text' : 'password'}
              required
              value={form.password}
              onChange={(e) => form.setPassword(e.target.value)}
              placeholder={
                form.mode === 'login' ? 'Enter password' : 'Min. 4 characters'
              }
              className={styles.inputPassword}
            />
            <button
              type="button"
              onClick={form.toggleShowPassword}
              aria-label={form.showPassword ? 'Hide password' : 'Show password'}
              className={styles.togglePwBtn}
            >
              {form.showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
          {form.mode === 'login' && (
            <p className={styles.hintText}>
              Tip: default user <code className={styles.hintCode}>default</code>{' '}
              uses password <code className={styles.hintCode}>default</code>.
            </p>
          )}
        </div>

        <Button
          type="submit"
          variant="primary"
          disabled={form.isLoading}
          className={styles.submitBtn}
        >
          {form.isLoading ? (
            'Processing...'
          ) : form.mode === 'login' ? (
            <>
              <LogIn size={14} /> Log In
            </>
          ) : (
            <>
              <UserPlus size={14} /> Register Account
            </>
          )}
        </Button>
      </form>
    </Modal>
  );
}
