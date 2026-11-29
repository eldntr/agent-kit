import React, { useState, useMemo } from 'react';
import {
  BookOpen,
  Brain,
  Cpu,
  PanelLeft,
  PanelLeftClose,
  PenLine,
  Search,
  Zap,
} from 'lucide-react';
import { useAppBranding } from '../../context/AppBrandingContext';
import type { ChatSession, UserProfile } from '../../../shared';
import { AgentLogo } from '../../ui';
import { partitionAndGroupSessions } from './session-grouping';
import {
  AutomationSessionList,
  DirectSessionList,
  UserAccountFooter,
} from './SidebarSessionLists';
import styles from './sidebar.module.css';

interface SidebarProps {
  isOpen: boolean;
  isMobile?: boolean;
  onToggle: () => void;
  sessions: ChatSession[];
  activeSessionId: string | null;
  onSelectSession: (id: string) => void;
  onNewSession: () => void;
  onDeleteSession: (id: string) => void;
  onOpenSettings: () => void;
  onOpenMCP: () => void;
  onOpenSkills: () => void;
  onOpenAutomations: () => void;
  activeSkillsCount?: number;
  automationsCount?: number;
  activeUserId?: string;
  currentUser?: UserProfile | null;
  onOpenLogin: () => void;
  onOpenRegister: () => void;
  onLogout: () => void;
}

export default function Sidebar({
  isOpen,
  isMobile = false,
  onToggle,
  sessions,
  activeSessionId,
  onSelectSession,
  onNewSession,
  onDeleteSession,
  onOpenSettings,
  onOpenMCP,
  onOpenSkills,
  onOpenAutomations,
  activeSkillsCount = 0,
  automationsCount = 0,
  activeUserId = 'default',
  currentUser = null,
  onOpenLogin,
  onOpenRegister,
  onLogout,
}: SidebarProps) {
  const branding = useAppBranding();
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);

  const { automationSessions, automationGroups, directSessions } = useMemo(
    () => partitionAndGroupSessions(sessions, searchQuery),
    [sessions, searchQuery]
  );

  const activeSession = sessions.find((s) => s.id === activeSessionId);
  const activeMemoryList = activeSession?.memory || [];

  if (!isOpen) {
    if (isMobile) return null;
    return (
      <button
        type="button"
        onClick={onToggle}
        title="Open sidebar"
        aria-label="Open sidebar"
        className={styles.collapsedToggle}
      >
        <PanelLeft size={16} />
      </button>
    );
  }

  return (
    <aside className={styles.sidebar}>
      <div className={styles.headerTop}>
        <div className={styles.brandGroup}>
          <AgentLogo size={20} />
          <span className={styles.brandName}>{branding.name.toUpperCase()}</span>
          <span className={styles.brandSep}>/</span>
          <span className={styles.brandSecondary}>{branding.badge}</span>
        </div>

        <div className={styles.headerActions}>
          <button
            type="button"
            onClick={() => setShowSearch((prev) => !prev)}
            title="Search conversations"
            aria-label="Search conversations"
            className={styles.iconBtn}
          >
            <Search size={15} />
          </button>
          <button
            type="button"
            onClick={onToggle}
            title="Collapse sidebar"
            aria-label="Collapse sidebar"
            className={styles.iconBtn}
          >
            <PanelLeftClose size={15} />
          </button>
        </div>
      </div>

      <div className={styles.newChatWrap}>
        <button
          type="button"
          onClick={onNewSession}
          className={styles.newChatBtn}
        >
          <PenLine size={14} className={styles.iconEmerald} />
          <span>New Chat</span>
        </button>
      </div>

      {showSearch && (
        <div className={styles.searchWrap}>
          <input
            type="text"
            placeholder="Filter sessions..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            autoFocus
            className={styles.searchInput}
          />
        </div>
      )}

      <nav className={styles.quickNav} aria-label="Workspace modules">
        <button type="button" onClick={onOpenMCP} className={styles.quickNavBtn}>
          <div className={styles.quickNavLeft}>
            <Cpu size={14} className={styles.iconSecondary} />
            <span>MCP Hub</span>
          </div>
          <span className={styles.quickNavBadge}>Catalog</span>
        </button>

        <button
          type="button"
          onClick={onOpenSkills}
          className={styles.quickNavBtn}
        >
          <div className={styles.quickNavLeft}>
            <BookOpen size={14} className={styles.iconEmerald} />
            <span>Skill Studio</span>
          </div>
          <span className={styles.quickNavBadge}>{activeSkillsCount} Active</span>
        </button>

        <button
          type="button"
          onClick={onOpenAutomations}
          className={styles.quickNavBtn}
        >
          <div className={styles.quickNavLeft}>
            <Zap size={14} className={styles.iconAmber} />
            <span>Automations</span>
          </div>
          <span className={styles.quickNavBadge}>
            {automationsCount > 0 ? `${automationsCount} Active` : 'Webhooks'}
          </span>
        </button>
      </nav>

      {activeMemoryList.length > 0 && (
        <div className={styles.memoryPanel}>
          <div className={styles.memoryHeader}>
            <Brain size={12} className={styles.iconInfo} />
            <span>Session Memory ({activeMemoryList.length})</span>
          </div>
          <div className={styles.memoryList}>
            {activeMemoryList.slice(-3).map((mem, idx) => (
              <div key={idx} className={styles.memoryItem} title={mem}>
                • {mem}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className={styles.historyScroll}>
        <AutomationSessionList
          totalCount={automationSessions.length}
          groups={automationGroups}
          activeSessionId={activeSessionId}
          onSelectSession={onSelectSession}
          onDeleteSession={onDeleteSession}
        />

        <DirectSessionList
          sessions={directSessions}
          activeSessionId={activeSessionId}
          onSelectSession={onSelectSession}
          onDeleteSession={onDeleteSession}
        />
      </div>

      <UserAccountFooter
        activeUserId={activeUserId}
        currentUser={currentUser}
        onOpenSettings={onOpenSettings}
        onOpenLogin={onOpenLogin}
        onOpenRegister={onOpenRegister}
        onLogout={onLogout}
      />
    </aside>
  );
}
