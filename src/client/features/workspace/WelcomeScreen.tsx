import React from 'react';
import { AgentLogo } from '../../ui';
import { useAppBranding } from '../../context/AppBrandingContext';
import ChatInput from '../chat/input/ChatInput';
import type { ChatAttachment } from '../../../shared';
import type { ModelCatalogItem } from '../../../shared';
import type { SkillItem } from '../../../shared';
import styles from './workspace.module.css';

interface WelcomeScreenProps {
  input: string;
  setInput: (next: string | ((prev: string) => string)) => void;
  onSend: (customPrompt?: string, attachments?: ChatAttachment[]) => void;
  onStop?: () => void;
  isLoading: boolean;
  availableSkills?: SkillItem[];
  onOpenSkills: () => void;
  onOpenMCP: () => void;
  selectedModel: string;
  availableModels: ModelCatalogItem[];
  onSelectModel: (modelId: string) => void;
  onRefreshModels?: () => void;
}

export default function WelcomeScreen({
  input,
  setInput,
  onSend,
  onStop,
  isLoading,
  availableSkills = [],
  onOpenSkills,
  onOpenMCP,
  selectedModel,
  availableModels,
  onSelectModel,
  onRefreshModels,
}: WelcomeScreenProps) {
  const branding = useAppBranding();

  return (
    <div className={styles.welcomeWrap}>
      <div className={styles.welcomeInner}>
        <div className={styles.welcomeHeader}>
          <div className={styles.welcomeBrandRow}>
            <AgentLogo size={24} />
            <h1 className={styles.welcomeTitle}>
              <span>{branding.name.toUpperCase()}</span>
              <span className={styles.welcomeSep}>/</span>
              <span className={styles.welcomeSecondary}>{branding.badge}</span>
            </h1>
          </div>
          <p className={styles.welcomeSubtitle}>{branding.subtitle}</p>
        </div>

        <ChatInput
          input={input}
          setInput={setInput}
          onSend={onSend}
          onStop={onStop}
          isLoading={isLoading}
          availableSkills={availableSkills}
          onOpenSkills={onOpenSkills}
          onOpenMCP={onOpenMCP}
          selectedModel={selectedModel}
          availableModels={availableModels}
          onSelectModel={onSelectModel}
          onRefreshModels={onRefreshModels}
        />
      </div>
    </div>
  );
}
