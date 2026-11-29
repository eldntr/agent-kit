import './globals.css';
import React from 'react';
import type { Metadata, Viewport } from 'next';
import { AppBrandingProvider } from '../client/context/AppBrandingContext';
import { getAppBranding } from '../system/config/app-manifest';

export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  const branding = getAppBranding();
  return {
    title: branding.title,
    description: branding.description,
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#09090b',
  interactiveWidget: 'resizes-content',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const branding = getAppBranding();

  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <AppBrandingProvider branding={branding}>
          {children}
        </AppBrandingProvider>
      </body>
    </html>
  );
}
