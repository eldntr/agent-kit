import { useState, useRef, useEffect, useCallback } from 'react';
import { useAppBranding } from '../../context/AppBrandingContext';
import { authApi, getUserIdStorageKey } from '../../api';
import type { UserProfile } from '../../../shared';

export type AuthMode = 'login' | 'register';

interface UseAuthFormOptions {
  initialMode: AuthMode;
  onAuthSuccess: (user: UserProfile) => void;
  onClose: () => void;
}

export function useAuthForm({
  initialMode,
  onAuthSuccess,
  onClose,
}: UseAuthFormOptions) {
  const branding = useAppBranding();
  const userIdStorageKey = getUserIdStorageKey(branding.storagePrefix);
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  const switchMode = useCallback((nextMode: AuthMode) => {
    setMode(nextMode);
    setErrorMsg('');
    setSuccessMsg('');
  }, []);

  const toggleShowPassword = useCallback(() => {
    setShowPassword((prev) => !prev);
  }, []);

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setErrorMsg('');
      setSuccessMsg('');
      setIsLoading(true);

      try {
        const res =
          mode === 'login'
            ? await authApi.login(username.trim().toLowerCase(), password)
            : await authApi.register({
                username: username.trim().toLowerCase(),
                password,
                name: name.trim() || username.trim(),
                email: email.trim(),
              });

        if (res.user) {
          try {
            window.localStorage.setItem(userIdStorageKey, res.user.username);
          } catch {
            // ignore storage errors
          }
          setSuccessMsg(
            mode === 'login'
              ? `Signed in as @${res.user.username}`
              : `Registered account @${res.user.username}`
          );

          const authenticatedUser = res.user;
          if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
          closeTimerRef.current = setTimeout(() => {
            onAuthSuccess(authenticatedUser);
            onClose();
          }, 450);
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : mode === 'login'
            ? 'Login failed'
            : 'Registration failed'
        );
      } finally {
        setIsLoading(false);
      }
    },
    [mode, username, password, name, email, userIdStorageKey, onAuthSuccess, onClose]
  );

  return {
    brandingName: branding.name,
    mode,
    username,
    setUsername,
    password,
    setPassword,
    name,
    setName,
    email,
    setEmail,
    showPassword,
    isLoading,
    errorMsg,
    successMsg,
    switchMode,
    toggleShowPassword,
    handleSubmit,
  };
}
