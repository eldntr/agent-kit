import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Brain,
  ChevronDown,
  ChevronRight,
  Cpu,
  LogIn,
  LogOut,
  MessageSquare,
  PanelLeft,
  PanelLeftClose,
  PenLine,
  Search,
  Settings,
  Trash2,
  UserPlus,
  Zap,
} from 'lucide-react';
import { useAppBranding } from './AppBrandingContext';
import { useClickOutside } from '../useBrowserHooks';
import { AgentLogo } from '../ui';
import { useWorkspace } from './WorkspaceContext';
import {
  getCleanAutomationSessionTitle,
  getSessionDecision,
  partitionAndGroupSessions,
} from './session-grouping';

export default function Sidebar() {
  const branding = useAppBranding();
  const ws = useWorkspace();
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [autoOpen, setAutoOpen] = useState(true);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [showUserMenu, setShowUserMenu] = useState(false);
  const footerRef = useRef<HTMLDivElement | null>(null);

  const closeMenu = useCallback(() => setShowUserMenu(false), []);
  useClickOutside(footerRef, showUserMenu, closeMenu, closeMenu);

  const { automationSessions, automationGroups, directSessions } = useMemo(
    () => partitionAndGroupSessions(ws.sessions, searchQuery),
    [ws.sessions, searchQuery]
  );

  const activeSession = ws.sessions.find((s) => s.id === ws.activeSessionId);
  const activeMemories = activeSession?.memory || [];
  const iconBtnCls =
    'flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer';

  if (!ws.isSidebarOpen) {
    if (ws.isMobile) return null;
    return (
      <button
        type="button"
        onClick={ws.toggleSidebar}
        title="Open sidebar"
        aria-label="Open sidebar"
        className="fixed top-3 left-3 z-20 flex h-8 w-8 items-center justify-center rounded-md border border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800 cursor-pointer"
      >
        <PanelLeft size={16} />
      </button>
    );
  }

  return (
    <aside className="fixed inset-y-0 left-0 z-40 flex w-[272px] shrink-0 flex-col border-r border-zinc-900 bg-[#0d0d10] md:static">
      <div className="flex items-center justify-between border-b border-zinc-900 px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <AgentLogo size={20} />
          <span className="truncate text-xs font-bold tracking-tight text-zinc-100">
            {branding.name.toUpperCase()}
          </span>
          <span className="text-zinc-700">/</span>
          <span className="font-mono text-[10px] font-semibold text-emerald-400">
            {branding.badge}
          </span>
        </div>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setShowSearch((p) => !p)}
            title="Search conversations"
            className={iconBtnCls}
          >
            <Search size={15} />
          </button>
          <button
            type="button"
            onClick={ws.toggleSidebar}
            title="Collapse sidebar"
            className={iconBtnCls}
          >
            <PanelLeftClose size={15} />
          </button>
        </div>
      </div>

      <div className="p-2.5 space-y-2">
        <button
          type="button"
          onClick={ws.handleNewSessionSafe}
          className="flex w-full items-center gap-2 rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-800 cursor-pointer"
        >
          <PenLine size={14} className="text-emerald-400" />
          <span>New Chat</span>
        </button>

        {showSearch && (
          <input
            type="text"
            autoFocus
            placeholder="Filter sessions..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-zinc-600"
          />
        )}

        <nav className="space-y-0.5" aria-label="Workspace modules">
          {[
            {
              label: 'MCP Hub',
              badge: 'Catalog',
              icon: <Cpu size={14} className="text-zinc-400" />,
              onClick: () => {
                ws.openModal('mcp');
                ws.closeSidebarOnMobile();
              },
            },
            {
              label: 'Skill Studio',
              badge: `${ws.activeSkillNames.length} Active`,
              icon: <BookOpen size={14} className="text-emerald-400" />,
              onClick: () => {
                ws.openModal('skills');
                ws.closeSidebarOnMobile();
              },
            },
            {
              label: 'Automations',
              badge: ws.automationsCount > 0 ? `${ws.automationsCount} Active` : 'Webhooks',
              icon: <Zap size={14} className="text-amber-400" />,
              onClick: () => {
                ws.openModal('automations');
                ws.closeSidebarOnMobile();
              },
            },
          ].map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={item.onClick}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-900 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                {item.icon}
                <span>{item.label}</span>
              </span>
              <span className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                {item.badge}
              </span>
            </button>
          ))}
        </nav>
      </div>

      {activeMemories.length > 0 && (
        <div className="mx-2.5 mb-2 rounded-md border border-zinc-800/80 bg-zinc-950/60 p-2 text-[11px]">
          <div className="mb-1 flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase text-zinc-400">
            <Brain size={12} className="text-sky-400" /> Session Memory ({activeMemories.length})
          </div>
          <div className="space-y-0.5 text-zinc-400">
            {activeMemories.slice(-3).map((mem, idx) => (
              <div key={idx} className="truncate" title={mem}>
                • {mem}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-2.5 pb-3 space-y-3">
        {automationSessions.length > 0 && (
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => setAutoOpen((p) => !p)}
              className="flex w-full items-center justify-between px-1 font-mono text-[10px] font-semibold uppercase tracking-wide text-zinc-500 hover:text-zinc-300 cursor-pointer"
            >
              <span className="flex items-center gap-1">
                {autoOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                <Zap size={12} /> Automations
              </span>
              <span>{automationSessions.length}</span>
            </button>

            {autoOpen &&
              Object.entries(automationGroups).map(([groupName, groupSessions]) => {
                const collapsed = Boolean(collapsedGroups[groupName]);
                return (
                  <div
                    key={groupName}
                    className="rounded-md border border-zinc-800/70 bg-zinc-950/40 p-1"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedGroups((p) => ({ ...p, [groupName]: !p[groupName] }))
                      }
                      className="flex w-full items-center justify-between px-1.5 py-1 text-[11px] font-medium text-zinc-300 cursor-pointer"
                    >
                      <span className="flex items-center gap-1 truncate">
                        {collapsed ? (
                          <ChevronRight size={12} className="text-zinc-500" />
                        ) : (
                          <ChevronDown size={12} className="text-amber-400" />
                        )}
                        <span className="truncate">{groupName}</span>
                      </span>
                      <span className="font-mono text-[10px] text-zinc-500">
                        {groupSessions.length}
                      </span>
                    </button>
                    {!collapsed &&
                      groupSessions.map((session) => {
                        const active = session.id === ws.activeSessionId;
                        const decision = getSessionDecision(session);
                        return (
                          <div
                            key={session.id}
                            className={`group flex items-center justify-between rounded px-1.5 py-1 text-xs ${
                              active
                                ? 'bg-zinc-800 text-zinc-100'
                                : 'text-zinc-400 hover:bg-zinc-900'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => ws.handleSelectSessionSafe(session.id)}
                              title={session.title}
                              className="flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer"
                            >
                              {decision === 'APPROVE' || decision === 'REJECT' ? (
                                <span
                                  className={`shrink-0 rounded px-1 font-mono text-[9px] font-bold ${
                                    decision === 'APPROVE'
                                      ? 'bg-emerald-500/15 text-emerald-400'
                                      : 'bg-rose-500/15 text-rose-400'
                                  }`}
                                >
                                  {decision}
                                </span>
                              ) : (
                                <Zap size={11} className="shrink-0 text-amber-400" />
                              )}
                              <span className="truncate">
                                {getCleanAutomationSessionTitle(session)}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => ws.handleDeleteSessionSafe(session.id)}
                              aria-label="Delete chat"
                              className="opacity-0 group-hover:opacity-100 p-0.5 text-zinc-500 hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        );
                      })}
                  </div>
                );
              })}
          </div>
        )}

        <div>
          <div className="mb-1 px-1 font-mono text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
            Chats ({directSessions.length})
          </div>
          {directSessions.length === 0 ? (
            <div className="px-2 py-2 text-xs text-zinc-600">No chat history yet.</div>
          ) : (
            <div className="space-y-0.5">
              {directSessions.map((session) => {
                const active = session.id === ws.activeSessionId;
                return (
                  <div
                    key={session.id}
                    className={`group flex items-center justify-between rounded-md px-2 py-1.5 text-xs ${
                      active
                        ? 'bg-zinc-800/90 text-zinc-100'
                        : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => ws.handleSelectSessionSafe(session.id)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                    >
                      <MessageSquare size={13} className="shrink-0 text-zinc-500" />
                      <span className="truncate">{session.title || 'New chat'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => ws.handleDeleteSessionSafe(session.id)}
                      aria-label="Delete chat"
                      className="opacity-0 group-hover:opacity-100 p-0.5 text-zinc-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div ref={footerRef} className="relative border-t border-zinc-900 p-2.5">
        {showUserMenu && (
          <div className="absolute right-2.5 bottom-[calc(100%+6px)] left-2.5 z-50 rounded-lg border border-zinc-800 bg-[#111114] p-2 shadow-2xl space-y-1.5">
            <div className="flex items-center gap-2 border-b border-zinc-800 pb-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-zinc-800 font-mono text-xs font-bold text-zinc-200">
                {ws.activeUserId.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-zinc-100">
                  {ws.currentUser?.name || `@${ws.activeUserId}`}
                </div>
                <div className="text-[10px] text-emerald-400">@{ws.activeUserId} • Active</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowUserMenu(false);
                ws.openAuthModal('login');
                ws.closeSidebarOnMobile();
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs text-zinc-200 hover:bg-zinc-900 cursor-pointer"
            >
              <LogIn size={13} className="text-zinc-400" /> Switch Account (Login)
            </button>
            <button
              type="button"
              onClick={() => {
                setShowUserMenu(false);
                ws.openAuthModal('register');
                ws.closeSidebarOnMobile();
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs text-zinc-200 hover:bg-zinc-900 cursor-pointer"
            >
              <UserPlus size={13} className="text-emerald-400" /> Register Account
            </button>
            {ws.activeUserId !== 'default' && (
              <button
                type="button"
                onClick={() => {
                  setShowUserMenu(false);
                  ws.handleLogoutSafe();
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs text-rose-400 hover:bg-rose-500/10 cursor-pointer"
              >
                <LogOut size={13} /> Log out
              </button>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowUserMenu((p) => !p)}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-md p-1 text-left hover:bg-zinc-900 cursor-pointer"
          >
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-zinc-800 font-mono text-xs font-bold text-zinc-200">
              {ws.activeUserId.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="truncate font-mono text-xs font-semibold text-zinc-200">
                @{ws.activeUserId}
              </div>
              <div className="text-[10px] text-zinc-500">Workspace</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              ws.openModal('settings');
              ws.closeSidebarOnMobile();
            }}
            title="Settings"
            aria-label="Settings"
            className={iconBtnCls}
          >
            <Settings size={16} />
          </button>
        </div>
      </div>
    </aside>
  );
}
