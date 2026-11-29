import React from 'react';
import { BookOpen, Plus, Search, Sparkles } from 'lucide-react';
import { AlertBanner, Button, ConfirmDialog, Modal, Tabs, type TabOption } from '../../ui';
import { useSkillHub, type SkillHubTab } from './useSkillHub';
import SkillCard from './SkillCard';
import SkillEditorForm from './SkillEditorForm';
import styles from './skills.module.css';

interface SkillHubModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeUserId?: string;
  activeSkillNames?: string[];
  onToggleSkillActive: (skillName: string) => void;
}

export default function SkillHubModal({
  isOpen,
  onClose,
  activeUserId = 'default',
  activeSkillNames = [],
  onToggleSkillActive,
}: SkillHubModalProps) {
  const hub = useSkillHub({
    isOpen,
    activeUserId,
    activeSkillNames,
    onToggleSkillActive,
  });

  const tabs: ReadonlyArray<TabOption<SkillHubTab>> = [
    { id: 'hub', label: `Hub (${hub.hubSkillsCount})` },
    { id: 'my_skills', label: `My Skills (${hub.mySkillsCount})` },
  ];

  const activeList =
    hub.activeTab === 'hub' ? hub.displayedHub : hub.displayedMy;

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        title="Skill Hub & SOP Studio"
        subtitle={`Workspace: @${activeUserId}`}
        icon={<BookOpen size={16} />}
        size="lg"
        subHeader={
          <Tabs
            items={tabs}
            activeId={hub.activeTab}
            onChange={(tab) => {
              hub.setErrorMsg('');
              hub.setActiveTab(tab);
            }}
            rightSlot={
              <Button
                variant={hub.activeTab === 'editor' ? 'primary' : 'secondary'}
                size="sm"
                onClick={hub.openCreate}
              >
                <Plus size={13} />
                <span>{hub.editingSkillId ? 'Edit Skill' : 'New Skill'}</span>
              </Button>
            }
          />
        }
      >
        <AlertBanner variant="error" message={hub.errorMsg} />

        {hub.activeTab !== 'editor' ? (
          <>
            <div className={styles.toolbar}>
              <div className={styles.searchBox}>
                <Search size={14} style={{ color: 'var(--text-muted)' }} />
                <input
                  type="text"
                  placeholder="Search skills, triggers, or SOP..."
                  value={hub.searchFilter}
                  onChange={(e) => hub.setSearchFilter(e.target.value)}
                  className={styles.searchInput}
                />
              </div>

              <select
                value={hub.categoryFilter}
                onChange={(e) => hub.setCategoryFilter(e.target.value)}
                className={styles.filterSelect}
              >
                <option value="all">All Categories</option>
                <option value="trading">Trading &amp; Signals</option>
                <option value="research">Market Research</option>
                <option value="coding">Python &amp; Data</option>
                <option value="general">General</option>
              </select>
            </div>

            <div className={styles.listStack}>
              {activeList.length === 0 ? (
                <div className={styles.emptyState}>
                  <Sparkles
                    size={22}
                    style={{
                      color: 'var(--accent-emerald-text)',
                      margin: '0 auto 8px',
                    }}
                  />
                  <div
                    style={{
                      fontSize: '0.86rem',
                      fontWeight: 600,
                      color: 'var(--text-primary)',
                      marginBottom: '4px',
                    }}
                  >
                    {hub.activeTab === 'hub'
                      ? 'No skills match your filter'
                      : `No custom skills for @${activeUserId}`}
                  </div>
                  <p style={{ fontSize: '0.76rem', marginBottom: '12px' }}>
                    {hub.activeTab === 'hub'
                      ? 'Try clearing your search or category filter.'
                      : 'Create a new SOP skill or fork one from the Hub.'}
                  </p>
                  {hub.activeTab === 'my_skills' && (
                    <Button variant="primary" size="sm" onClick={hub.openCreate}>
                      <Plus size={13} /> Create First Skill
                    </Button>
                  )}
                </div>
              ) : (
                activeList.map((skill) => (
                  <SkillCard
                    key={skill.id || skill.name}
                    skill={skill}
                    isActive={activeSkillNames.includes(skill.name)}
                    isExpanded={hub.expandedSkillId === skill.id}
                    isMyTab={hub.activeTab === 'my_skills'}
                    activeUserId={activeUserId}
                    onToggleActive={onToggleSkillActive}
                    onToggleExpand={(id) =>
                      hub.setExpandedSkillId((prev) => (prev === id ? null : id))
                    }
                    onCustomize={hub.openCustomize}
                    onEdit={hub.openEdit}
                    onDelete={hub.setPendingDelete}
                  />
                ))
              )}
            </div>
          </>
        ) : (
          <SkillEditorForm
            values={hub.formValues}
            isEditing={Boolean(hub.editingSkillId)}
            isSubmitting={hub.isSubmitting}
            onChange={(patch) =>
              hub.setFormValues((prev) => ({ ...prev, ...patch }))
            }
            onCancel={hub.cancelEditor}
            onSubmit={hub.saveSkill}
          />
        )}
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(hub.pendingDelete)}
        title="Delete Skill"
        message={`Delete "${hub.pendingDelete?.title ?? ''}"? This cannot be undone.`}
        confirmLabel="Delete"
        onConfirm={hub.confirmDelete}
        onCancel={() => hub.setPendingDelete(null)}
      />
    </>
  );
}
