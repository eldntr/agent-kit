import React, { useState, useRef, useCallback } from 'react';
import {
  ChevronDown,
  ChevronRight,
  LogIn,
  LogOut,
  MessageSquare,
  Settings,
  Trash2,
  UserPlus,
  Zap,
} from 'lucide-react';
import { useClickOutside } from '../../hooks/useBrowserHooks';
import type { ChatSession, UserProfile } from '../../../shared';
import {
  getCleanAutomationSessionTitle,
  getSessionDecision,
} from './session-grouping';
import styles from './sidebar.module.css';

interface AutomationSessionListProps {
  totalCount: number;
  groups: Record<string, ChatSession[]>;
  activeSessionId: string | null;
  onSelectSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
}

export function AutomationSessionList({
  totalCount,
  groups,
  activeSessionId,
  onSelectSession,
  onDeleteSession,
}: AutomationSessionListProps) {
  const [isSectionOpen, setIsSectionOpen] = useState(true);
  const [collapsedGroups, setCollapsedGroups] = useState<
    Record<string, boolean>
  >({});

  if (totalCount === 0) return null;

  const toggleGroup = (name: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [name]: !prev[name] }));
  };

  return (
    <div className={styles.autoSection}>
      <button
        type="button"
        onClick={() => setIsSectionOpen((prev) => !prev)}
        className={styles.autoSectionToggle}
      >
        <div className={styles.autoSectionLeft}>
          {isSectionOpen ? (
            <ChevronDown size={13} />
          ) : (
            <ChevronRight size={13} />
          )}
          <Zap size={12} />
          <span>Automations</span>
        </div>
        <span className={styles.autoGroupCount}>{totalCount}</span>
      </button>

      {isSectionOpen && (
        <div className={styles.autoGroupsStack}>
          {Object.entries(groups).map(([groupName, groupSessions]) => {
            const isCollapsed = Boolean(collapsedGroups[groupName]);
            const hasActive = groupSessions.some(
              (s) => s.id === activeSessionId
            );

            return (
              <div
                key={groupName}
                className={`${styles.autoGroupCard} ${
                  hasActive ? styles.autoGroupCardActive : ''
                }`.trim()}
              >
                <button
                  type="button"
                  onClick={() => toggleGroup(groupName)}
                  className={styles.autoGroupHeaderBtn}
                >
                  <div className={styles.autoGroupLeft}>
                    {isCollapsed ? (
                      <ChevronRight size={12} className={styles.iconMuted} />
                    ) : (
                      <ChevronDown size={12} className={styles.iconAmber} />
                    )}
                    <span
                      className={`${styles.autoGroupTitle} ${
                        hasActive ? styles.autoGroupTitleActive : ''
                      }`.trim()}
                    >
                      {groupName}
                    </span>
                  </div>
                  <span className={styles.autoGroupCount}>
                    {groupSessions.length}
                  </span>
                </button>

                {!isCollapsed && (
                  <div className={styles.autoSessionList}>
                    {groupSessions.map((session) => {
                      const isActive = session.id === activeSessionId;
                      const decision = getSessionDecision(session);
                      const cleanTitle = getCleanAutomationSessionTitle(session);

                      return (
                        <div
                          key={session.id}
                          className={`${styles.sessionRow} ${
                            isActive ? styles.sessionRowActive : ''
                          }`.trim()}
                        >
                          <button
                            type="button"
                            onClick={() => onSelectSession(session.id)}
                            className={styles.sessionSelectBtn}
                            title={session.title}
                          >
                            {decision === 'APPROVE' ? (
                              <span
                                className={`${styles.decisionBadge} ${styles.decisionApprove}`}
                              >
                                APPROVE
                              </span>
                            ) : decision === 'REJECT' ? (
                              <span
                                className={`${styles.decisionBadge} ${styles.decisionReject}`}
                              >
                                REJECT
                              </span>
                            ) : (
                              <Zap size={11} className={styles.iconAmber} />
                            )}
                            <span className={styles.sessionTitleText}>
                              {cleanTitle}
                            </span>
                          </button>

                          <div className={styles.sessionRowMeta}>
                            {isActive && (
                              <span
                                className={`${styles.activeDot} ${styles.activeDotAmber}`}
                              />
                            )}
                            <button
                              type="button"
                              onClick={() => onDeleteSession(session.id)}
                              title="Delete chat"
                              aria-label="Delete chat"
                              className={styles.deleteBtn}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface DirectSessionListProps {
  sessions: ChatSession[];
  activeSessionId: string | null;
  onSelectSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
}

export function DirectSessionList({
  sessions,
  activeSessionId,
  onSelectSession,
  onDeleteSession,
}: DirectSessionListProps) {
  return (
    <div>
      <div className={styles.sectionLabel}>Chats ({sessions.length})</div>

      {sessions.length === 0 ? (
        <div className={styles.emptyHistory}>No chat history yet.</div>
      ) : (
        <div className={styles.directSessionList}>
          {sessions.map((session) => {
            const isActive = session.id === activeSessionId;
            return (
              <div
                key={session.id}
                className={`${styles.sessionRow} ${
                  isActive ? styles.sessionRowActive : ''
                }`.trim()}
              >
                <button
                  type="button"
                  onClick={() => onSelectSession(session.id)}
                  className={styles.sessionSelectBtn}
                >
                  <MessageSquare size={13} className={styles.iconMuted} />
                  <span className={styles.sessionTitleText}>
                    {session.title || 'New chat'}
                  </span>
                </button>

                <div className={styles.sessionRowMeta}>
                  {isActive && <span className={styles.activeDot} />}
                  <button
                    type="button"
                    onClick={() => onDeleteSession(session.id)}
                    title="Delete chat"
                    aria-label="Delete chat"
                    className={styles.deleteBtn}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface UserAccountFooterProps {
  activeUserId: string;
  currentUser: UserProfile | null;
  onOpenSettings: () => void;
  onOpenLogin: () => void;
  onOpenRegister: () => void;
  onLogout: () => void;
}

export function UserAccountFooter({
  activeUserId,
  currentUser,
  onOpenSettings,
  onOpenLogin,
  onOpenRegister,
  onLogout,
}: UserAccountFooterProps) {
  const [showUserSwitcher, setShowUserSwitcher] = useState(false);
  const footerRef = useRef<HTMLDivElement | null>(null);

  const closeSwitcher = useCallback(() => setShowUserSwitcher(false), []);
  useClickOutside(footerRef, showUserSwitcher, closeSwitcher, closeSwitcher);

  const userInitials = activeUserId.slice(0, 2).toUpperCase();

  return (
    <div ref={footerRef} className={styles.footerArea}>
      {showUserSwitcher && (
        <div className={styles.userPopover}>
          <div className={styles.userPopoverCard}>
            <div className={styles.avatarBadge}>{userInitials}</div>
            <div className={styles.userMetaWrap}>
              <div className={styles.userDisplayName}>
                {currentUser?.name || `@${activeUserId}`}
              </div>
              <div className={styles.userActiveStatus}>
                <span className={styles.activeDot} />
                <span>@{activeUserId} • Active</span>
              </div>
            </div>
          </div>

          <div className={styles.userActionList}>
            <button
              type="button"
              onClick={() => {
                setShowUserSwitcher(false);
                onOpenLogin();
              }}
              className={styles.userActionBtn}
            >
              <LogIn size={13} className={styles.iconSecondary} />
              <span>Switch Account (Login)</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowUserSwitcher(false);
                onOpenRegister();
              }}
              className={styles.userActionBtn}
            >
              <UserPlus size={13} className={styles.iconEmerald} />
              <span>Register Account</span>
            </button>

            {activeUserId !== 'default' && (
              <button
                type="button"
                onClick={() => {
                  setShowUserSwitcher(false);
                  onLogout();
                }}
                className={`${styles.userActionBtn} ${styles.userActionDanger}`}
              >
                <LogOut size={13} />
                <span>Log out</span>
              </button>
            )}
          </div>
        </div>
      )}

      <div className={styles.footerBar}>
        <button
          type="button"
          onClick={() => setShowUserSwitcher((prev) => !prev)}
          title="Switch workspace account"
          className={styles.profileTrigger}
        >
          <div className={styles.avatarBadge}>{userInitials}</div>
          <div className={styles.footerUserWrap}>
            <div className={styles.footerUserHandle}>@{activeUserId}</div>
            <div className={styles.footerUserRole}>Workspace</div>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          title="Settings"
          aria-label="Settings"
          className={styles.iconBtn}
        >
          <Settings size={16} />
        </button>
      </div>
    </div>
  );
}
