import { useState, useEffect, useCallback } from 'react';
import { useAppBranding } from '../../../context/AppBrandingContext';
import { authApi, getUserIdStorageKey } from '../../../api';
import type { UserProfile } from '../../../../shared';

export function useWorkspaceAuth() {
  const branding = useAppBranding();
  const userIdStorageKey = getUserIdStorageKey(branding.storagePrefix);
  const [activeUserId, setActiveUserId] = useState('default');
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [userHydrated, setUserHydrated] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(userIdStorageKey);
      if (saved) setActiveUserId(saved);
    } catch {
      // ignore storage errors
    } finally {
      setUserHydrated(true);
    }
  }, [userIdStorageKey]);

  useEffect(() => {
    if (!userHydrated) return;
    const controller = new AbortController();

    authApi
      .getMe(controller.signal)
      .then((res) => {
        if (res?.authenticated && res?.user?.username) {
          if (res.user.username !== activeUserId) {
            try {
              window.localStorage.setItem(userIdStorageKey, res.user.username);
            } catch {
              // ignore storage errors
            }
            setActiveUserId(res.user.username);
          }
          setCurrentUser(res.user);
        } else if (res?.user) {
          setCurrentUser(res.user);
        }
      })
      .catch((err) => {
        if ((err as Error)?.name === 'AbortError') return;
        setCurrentUser(null);
        if (activeUserId !== 'default') {
          try {
            window.localStorage.removeItem(userIdStorageKey);
          } catch {
            // ignore storage errors
          }
          setActiveUserId('default');
        }
      });

    return () => controller.abort();
  }, [activeUserId, userHydrated, userIdStorageKey]);

  const changeUser = useCallback(
    (newUserId: string) => {
      try {
        window.localStorage.setItem(userIdStorageKey, newUserId);
      } catch (err) {
        console.warn('Failed to persist user_id:', err);
      }
      setActiveUserId(newUserId);
    },
    [userIdStorageKey]
  );

  const handleAuthSuccess = useCallback(
    (user: UserProfile) => {
      setCurrentUser(user);
      changeUser(user.username);
    },
    [changeUser]
  );

  const handleLogout = useCallback(() => {
    void authApi.logout().catch(() => {});
    try {
      window.localStorage.removeItem(userIdStorageKey);
    } catch {
      // ignore
    }
    setCurrentUser(null);
    setActiveUserId('default');
  }, [userIdStorageKey]);

  return {
    activeUserId,
    currentUser,
    userHydrated,
    handleAuthSuccess,
    handleLogout,
  };
}
