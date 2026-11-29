'use client';

import React, { createContext, useContext, useEffect } from 'react';
import { setStoragePrefix } from '../api';
import {
  DEFAULT_APP_BRANDING,
  type AppBrandingConfig,
} from '../../shared';

const AppBrandingContext = createContext<AppBrandingConfig>(DEFAULT_APP_BRANDING);

interface AppBrandingProviderProps {
  branding: AppBrandingConfig;
  children: React.ReactNode;
}

export function AppBrandingProvider({
  branding,
  children,
}: AppBrandingProviderProps) {
  setStoragePrefix(branding.storagePrefix);

  useEffect(() => {
    setStoragePrefix(branding.storagePrefix);
  }, [branding.storagePrefix]);

  return (
    <AppBrandingContext.Provider value={branding}>
      {children}
    </AppBrandingContext.Provider>
  );
}

export function useAppBranding(): AppBrandingConfig {
  return useContext(AppBrandingContext);
}
