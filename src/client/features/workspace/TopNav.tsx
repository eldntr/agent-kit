import React from 'react';
import { PenLine, PanelLeft } from 'lucide-react';
import { AgentLogo } from '../../ui';
import { useAppBranding } from '../../context/AppBrandingContext';
import styles from './workspace.module.css';

interface TopNavProps {
  isMobile?: boolean;
  onToggleSidebar: () => void;
  onNewChat: () => void;
  activeTitle?: string;
}

export default function TopNav({
  isMobile = false,
  onToggleSidebar,
  onNewChat,
  activeTitle,
}: TopNavProps) {
  const branding = useAppBranding();
  const resolvedTitle = activeTitle || branding.name;

  if (isMobile) {
    return (
      <header className={styles.mobileTopbar}>
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label="Open menu"
          title="Open sidebar"
          className={styles.mobileIconBtn}
        >
          <PanelLeft size={17} />
        </button>

        <div className={styles.mobileTitleGroup}>
          <AgentLogo size={18} />
          <span className={styles.mobileTitle}>{resolvedTitle}</span>
        </div>

        <button
          type="button"
          onClick={onNewChat}
          aria-label="New conversation"
          title="New conversation"
          className={styles.mobileIconBtn}
        >
          <PenLine size={16} />
        </button>
      </header>
    );
  }

  return (
    <div className={styles.desktopTopBar}>
      <button
        type="button"
        onClick={onNewChat}
        title="New conversation"
        aria-label="New conversation"
        className={styles.desktopIconBtn}
      >
        <PenLine size={15} />
      </button>
    </div>
  );
}
