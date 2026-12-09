import React from 'react';
import { PanelLeft, PenLine } from 'lucide-react';
import { useAppBranding } from './AppBrandingContext';
import { AgentLogo } from '../ui';
import { useWorkspace } from './WorkspaceContext';

export default function TopNav() {
  const branding = useAppBranding();
  const ws = useWorkspace();
  const title = ws.activeSessionTitle || branding.name;
  const btnCls =
    'flex h-8 w-8 items-center justify-center rounded-md border border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer';

  if (ws.isMobile) {
    return (
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-zinc-900 bg-[#09090b] px-3">
        <button type="button" onClick={ws.toggleSidebar} aria-label="Open menu" className={btnCls}>
          <PanelLeft size={17} />
        </button>
        <div className="flex min-w-0 items-center gap-2">
          <AgentLogo size={18} />
          <span className="truncate text-xs font-semibold text-zinc-200">{title}</span>
        </div>
        <button
          type="button"
          onClick={ws.handleNewSessionSafe}
          aria-label="New conversation"
          className={btnCls}
        >
          <PenLine size={16} />
        </button>
      </header>
    );
  }

  return (
    <div className="pointer-events-none absolute top-3 right-4 z-10 flex justify-end">
      <button
        type="button"
        onClick={ws.handleNewSessionSafe}
        title="New conversation"
        aria-label="New conversation"
        className={`pointer-events-auto ${btnCls}`}
      >
        <PenLine size={15} />
      </button>
    </div>
  );
}
