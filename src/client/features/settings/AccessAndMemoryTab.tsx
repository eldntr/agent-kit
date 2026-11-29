import React from 'react';
import { Brain, Check, Copy, KeyRound, Plus, Trash2 } from 'lucide-react';
import { AlertBanner, Button, Input, Select } from '../../ui';
import { useAccessAndMemory } from './useAccessAndMemory';
import styles from './settings.module.css';

interface AccessAndMemoryTabProps {
  activeUserId: string;
}

export default function AccessAndMemoryTab({
  activeUserId,
}: AccessAndMemoryTabProps) {
  const {
    keys,
    memories,
    errorMsg,
    newKeyName,
    setNewKeyName,
    createdRawKey,
    copiedKey,
    newMemoryContent,
    setNewMemoryContent,
    newMemoryCategory,
    setNewMemoryCategory,
    handleCreateKey,
    handleRevokeKey,
    handleAddMemory,
    handleDeleteMemory,
    copyRawKey,
  } = useAccessAndMemory(activeUserId);

  return (
    <div className={styles.sectionStack}>
      {errorMsg && <AlertBanner variant="error" message={errorMsg} />}

      {/* 1. API Keys */}
      <div className={styles.sliderCard}>
        <div className={styles.sliderHeader}>
          <div className={styles.cardTitleGroup}>
            <KeyRound size={15} className={styles.cardTitleIcon} />
            <strong className={styles.cardTitleText}>
              API Keys ({keys.length})
            </strong>
          </div>
          <span className={styles.cardSubLabel}>
            Bearer token for webhooks &amp; scripts
          </span>
        </div>

        <form onSubmit={handleCreateKey} className={styles.inlineForm}>
          <Input
            type="text"
            value={newKeyName}
            onChange={(e) => setNewKeyName(e.target.value)}
            placeholder="Key label (e.g. Webhook Runner)"
            className={styles.flexInput}
          />
          <Button type="submit" variant="secondary" size="sm">
            <Plus size={12} /> Create Key
          </Button>
        </form>

        {createdRawKey && (
          <div className={`${styles.infoBox} ${styles.rawKeyBox}`}>
            <code className={styles.rawKeyCode}>{createdRawKey}</code>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={copyRawKey}
            >
              {copiedKey ? <Check size={12} /> : <Copy size={12} />}
              {copiedKey ? 'Copied' : 'Copy'}
            </Button>
          </div>
        )}

        <div className={styles.rowStack}>
          {keys.length === 0 ? (
            <span className={styles.helperText}>No API keys created yet.</span>
          ) : (
            keys.map((k) => (
              <div key={k.id} className={styles.serverRow}>
                <div>
                  <div className={styles.serverTitle}>{k.name}</div>
                  <div className={styles.serverUrl}>
                    <code>{k.prefix}...</code> · Created{' '}
                    {new Date(k.created_at).toLocaleDateString()}
                  </div>
                </div>
                <Button
                  type="button"
                  variant="danger"
                  size="icon"
                  onClick={() => handleRevokeKey(k.id)}
                  title="Revoke API key"
                >
                  <Trash2 size={12} />
                </Button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* 2. Long-Term User Memory */}
      <div className={styles.sliderCard}>
        <div className={styles.sliderHeader}>
          <div className={styles.cardTitleGroup}>
            <Brain size={15} className={styles.cardTitleIcon} />
            <strong className={styles.cardTitleText}>
              Long-Term User Memory ({memories.length})
            </strong>
          </div>
        </div>

        <form onSubmit={handleAddMemory} className={styles.inlineFormWrap}>
          <Select
            value={newMemoryCategory}
            onChange={(e) => setNewMemoryCategory(e.target.value)}
            className={styles.categorySelect}
          >
            <option value="preference">Preference</option>
            <option value="fact">Fact</option>
            <option value="workflow">Workflow</option>
            <option value="general">General</option>
          </Select>
          <Input
            type="text"
            value={newMemoryContent}
            onChange={(e) => setNewMemoryContent(e.target.value)}
            placeholder="e.g. Always answer concisely in Indonesian"
            className={styles.flexInputWide}
          />
          <Button type="submit" variant="secondary" size="sm">
            <Plus size={12} /> Remember
          </Button>
        </form>

        <div className={styles.rowStackScroll}>
          {memories.length === 0 ? (
            <span className={styles.helperText}>
              No cross-session memories stored yet.
            </span>
          ) : (
            memories.map((mem) => (
              <div key={mem.id} className={styles.serverRow}>
                <div className={styles.memoryContentWrap}>
                  <div className={styles.memoryContent}>{mem.content}</div>
                  <div className={styles.serverUrl}>{mem.category}</div>
                </div>
                <Button
                  type="button"
                  variant="danger"
                  size="icon"
                  onClick={() => handleDeleteMemory(mem.id)}
                  title="Delete memory"
                >
                  <Trash2 size={12} />
                </Button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
