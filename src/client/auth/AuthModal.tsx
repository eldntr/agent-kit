import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Lock, LogIn, Mail, User, UserPlus } from 'lucide-react';
import type { UserProfile } from '../../shared';
import { authApi, getUserIdStorageKey } from '../api';
import { useAppBranding } from '../shell/AppBrandingContext';
import { AlertBanner, Button, FieldLabel, Input, Modal, Tabs, type TabOption } from '../ui';

export type AuthMode = 'login' | 'register';

const AUTH_TABS: ReadonlyArray<TabOption<AuthMode>> = [
  { id: 'login', label: 'Log In', icon: <LogIn size={13} /> },
  { id: 'register', label: 'Register', icon: <UserPlus size={13} /> },
];

export default function AuthModal({
  isOpen,
  onClose,
  initialMode = 'login',
  onAuthSuccess,
}: {
  isOpen: boolean;
  onClose: () => void;
  initialMode?: AuthMode;
  onAuthSuccess: (user: UserProfile) => void;
}) {
  const branding = useAppBranding();
  const userKey = getUserIdStorageKey(branding.storagePrefix);
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    []
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setOk('');
    setLoading(true);
    try {
      const cleanUser = username.trim().toLowerCase();
      const res =
        mode === 'login'
          ? await authApi.login(cleanUser, password)
          : await authApi.register({
              username: cleanUser,
              password,
              name: name.trim() || username.trim(),
              email: email.trim(),
            });
      if (res.user) {
        try {
          window.localStorage.setItem(userKey, res.user.username);
        } catch {
          // ignore
        }
        setOk(
          mode === 'login'
            ? `Signed in as @${res.user.username}`
            : `Registered account @${res.user.username}`
        );
        const authed = res.user;
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => {
          onAuthSuccess(authed);
          onClose();
        }, 450);
      }
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={mode === 'login' ? `Sign in to ${branding.name}` : 'Register Account'}
      subtitle="Multi-User Workspace & Private Sessions"
      icon={mode === 'login' ? <LogIn size={16} /> : <UserPlus size={16} />}
      size="sm"
      subHeader={
        <Tabs
          items={AUTH_TABS}
          activeId={mode}
          onChange={(m) => {
            setMode(m);
            setErr('');
            setOk('');
          }}
        />
      }
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <AlertBanner variant="error" message={err} />
        <AlertBanner variant="success" message={ok} />

        <div>
          <FieldLabel>Username</FieldLabel>
          <div className="relative">
            <span className="absolute top-1/2 left-3 -translate-y-1/2 font-mono text-xs text-zinc-500">
              @
            </span>
            <Input
              type="text"
              mono
              required
              autoFocus
              value={username}
              onChange={(e) => setUsername(e.target.value.toLowerCase())}
              placeholder="trader_alpha"
              className="pl-7"
            />
          </div>
        </div>

        {mode === 'register' && (
          <>
            <div>
              <FieldLabel>Display Name</FieldLabel>
              <div className="relative">
                <User
                  size={14}
                  className="absolute top-1/2 left-3 -translate-y-1/2 text-zinc-500"
                />
                <Input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alpha Trader"
                  className="pl-8"
                />
              </div>
            </div>
            <div>
              <FieldLabel>Email (Optional)</FieldLabel>
              <div className="relative">
                <Mail
                  size={14}
                  className="absolute top-1/2 left-3 -translate-y-1/2 text-zinc-500"
                />
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="user@example.com"
                  className="pl-8"
                />
              </div>
            </div>
          </>
        )}

        <div>
          <FieldLabel>Password</FieldLabel>
          <div className="relative">
            <Lock size={14} className="absolute top-1/2 left-3 -translate-y-1/2 text-zinc-500" />
            <Input
              type={showPw ? 'text' : 'password'}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'login' ? 'Enter password' : 'Min. 4 characters'}
              className="pl-8 pr-9"
            />
            <button
              type="button"
              onClick={() => setShowPw((p) => !p)}
              aria-label={showPw ? 'Hide password' : 'Show password'}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
            >
              {showPw ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
          {mode === 'login' && (
            <p className="mt-1.5 text-[11px] text-zinc-500">
              Tip: default user <code className="font-mono text-zinc-300">default</code> uses
              password <code className="font-mono text-zinc-300">default</code>.
            </p>
          )}
        </div>

        <Button type="submit" variant="primary" disabled={loading} className="w-full">
          {loading ? (
            'Processing...'
          ) : mode === 'login' ? (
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
