import type React from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  Globe,
  Lock,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { SkillFormValues, SkillItem } from '../../shared';
import { skillsApi } from '../api';
import {
  AlertBanner,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  FieldLabel,
  Input,
  Modal,
  Select,
  Tabs,
  Textarea,
  type TabOption,
} from '../ui';

type SkillHubTab = 'hub' | 'my_skills' | 'editor';

const EMPTY_FORM: SkillFormValues = {
  name: '',
  title: '',
  category: 'general',
  description: '',
  triggers: '',
  content: `<skill name="custom_workflow">\n## Workflow SOP\n1. Outline the plan in \`manage_todos\`.\n2. Gather live data via connected MCP tools.\n3. Verify calculations or plots in \`run_python_sandbox\`.\n4. Save key facts to \`remember_in_session\`.\n</skill>`,
  is_public: false,
};

export default function SkillHubModal({
  isOpen,
  onClose,
  activeUserId = 'default',
  activeSkillNames = [],
  onToggleSkillActive,
}: {
  isOpen: boolean;
  onClose: () => void;
  activeUserId?: string;
  activeSkillNames?: string[];
  onToggleSkillActive: (skillName: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<SkillHubTab>('hub');
  const [hubSkills, setHubSkills] = useState<SkillItem[]>([]);
  const [mySkills, setMySkills] = useState<SkillItem[]>([]);
  const [searchFilter, setSearchFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<SkillFormValues>(EMPTY_FORM);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [pendingDelete, setPendingDelete] = useState<SkillItem | null>(null);

  const fetchSkills = useCallback(async (signal?: AbortSignal) => {
    try {
      const data = await skillsApi.listSkills(signal);
      setHubSkills(data.hub_skills || data.skills || []);
      setMySkills(data.my_skills || []);
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') console.warn('Failed to load skills:', err);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const ctrl = new AbortController();
    void fetchSkills(ctrl.signal);
    return () => ctrl.abort();
  }, [isOpen, activeUserId, fetchSkills]);

  const filterList = useCallback(
    (list: SkillItem[]) => {
      const q = searchFilter.trim().toLowerCase();
      return list.filter(
        (item) =>
          (categoryFilter === 'all' || item.category === categoryFilter) &&
          (!q ||
            item.title.toLowerCase().includes(q) ||
            item.name.toLowerCase().includes(q) ||
            (item.description || '').toLowerCase().includes(q) ||
            (item.triggers || []).some((t) => t.toLowerCase().includes(q)))
      );
    },
    [categoryFilter, searchFilter]
  );

  const activeList = useMemo(
    () => filterList(activeTab === 'hub' ? hubSkills : mySkills),
    [filterList, activeTab, hubSkills, mySkills]
  );

  const openEditor = (skill?: SkillItem, asFork = false) => {
    setErrorMsg('');
    if (!skill) {
      setEditingId(null);
      setForm(EMPTY_FORM);
    } else {
      setEditingId(asFork ? null : skill.id);
      setForm({
        name: asFork ? `${skill.name}_${activeUserId}` : skill.name,
        title: asFork ? `${skill.title} (@${activeUserId})` : skill.title,
        category: skill.category || 'general',
        description: skill.description || '',
        triggers: (skill.triggers || []).join(', '),
        content: skill.content || '',
        is_public: asFork ? false : Boolean(skill.is_public),
      });
    }
    setActiveTab('editor');
  };

  const saveSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!form.name.trim() || !form.title.trim() || !form.content.trim()) {
      setErrorMsg('Skill title, slug ID, and SOP content are required.');
      return;
    }
    setIsSubmitting(true);
    try {
      const payload = {
        name: form.name.trim().toLowerCase().replace(/\s+/g, '_'),
        title: form.title.trim(),
        category: form.category,
        description: form.description.trim(),
        triggers: form.triggers
          .split(',')
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean),
        content: form.content.trim(),
        is_public: form.is_public,
      };
      const saved = editingId
        ? await skillsApi.updateSkill(editingId, payload)
        : await skillsApi.createSkill(payload);
      if (saved?.name && !activeSkillNames.includes(saved.name)) onToggleSkillActive(saved.name);
      await fetchSkills();
      setEditingId(null);
      setForm(EMPTY_FORM);
      setActiveTab('my_skills');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save skill.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    const target = pendingDelete;
    setPendingDelete(null);
    try {
      await skillsApi.deleteSkill(target.id || target.name);
      await fetchSkills();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete skill.');
    }
  };

  const tabs: ReadonlyArray<TabOption<SkillHubTab>> = [
    { id: 'hub', label: `Hub (${hubSkills.length})` },
    { id: 'my_skills', label: `My Skills (${mySkills.length})` },
  ];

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
            activeId={activeTab}
            onChange={(t) => {
              setErrorMsg('');
              setActiveTab(t);
            }}
            rightSlot={
              <Button
                variant={activeTab === 'editor' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => openEditor()}
              >
                <Plus size={13} /> <span>{editingId ? 'Edit Skill' : 'New Skill'}</span>
              </Button>
            }
          />
        }
      >
        <AlertBanner variant="error" message={errorMsg} />

        {activeTab !== 'editor' ? (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-52">
                <Search
                  size={14}
                  className="absolute top-1/2 left-3 -translate-y-1/2 text-zinc-500"
                />
                <Input
                  placeholder="Search skills, triggers, or SOP..."
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                  className="pl-8"
                />
              </div>
              <Select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-48"
              >
                <option value="all">All Categories</option>
                <option value="trading">Trading &amp; Signals</option>
                <option value="research">Market Research</option>
                <option value="coding">Python &amp; Data</option>
                <option value="general">General</option>
              </Select>
            </div>

            {!activeList.length ? (
              <EmptyState
                icon={<Sparkles size={22} className="text-emerald-400" />}
                title={
                  activeTab === 'hub'
                    ? 'No skills match your filter'
                    : `No custom skills for @${activeUserId}`
                }
                description={
                  activeTab === 'hub'
                    ? 'Try clearing your search or category filter.'
                    : 'Create a new SOP skill or fork one from the Hub.'
                }
                action={
                  activeTab === 'my_skills' ? (
                    <Button variant="primary" size="sm" onClick={() => openEditor()}>
                      <Plus size={13} /> Create First Skill
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <div className="space-y-2.5">
                {activeList.map((skill) => {
                  const isActive = activeSkillNames.includes(skill.name);
                  const isExpanded = expandedId === skill.id;
                  const isOwner = skill.user_id === activeUserId && !skill.is_system;
                  return (
                    <div
                      key={skill.id || skill.name}
                      className={`rounded-lg border p-3.5 space-y-2 ${
                        isActive
                          ? 'border-emerald-500/40 bg-zinc-900/60'
                          : 'border-zinc-800 bg-zinc-950/50'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-semibold text-zinc-100">
                              {skill.title}
                            </span>
                            <Badge mono>{skill.name}</Badge>
                            {skill.is_system ? (
                              <Badge tone="neutral">Official Hub</Badge>
                            ) : skill.is_public ? (
                              <Badge tone="info">
                                <Globe size={10} /> Public (@{skill.user_id})
                              </Badge>
                            ) : (
                              <Badge tone="amber">
                                <Lock size={10} /> Private (@{skill.user_id})
                              </Badge>
                            )}
                          </div>
                          {skill.description && (
                            <p className="text-xs text-zinc-400">{skill.description}</p>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button
                            variant={isActive ? 'primary' : 'secondary'}
                            size="sm"
                            onClick={() => onToggleSkillActive(skill.name)}
                          >
                            <CheckCircle2 size={13} />
                            <span>{isActive ? 'Active' : 'Enable'}</span>
                          </Button>
                          {!isOwner && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => openEditor(skill, true)}
                            >
                              <Copy size={12} /> <span>Fork</span>
                            </Button>
                          )}
                          {(isOwner || activeTab === 'my_skills') && !skill.is_system && (
                            <>
                              <Button
                                variant="secondary"
                                size="icon"
                                onClick={() => openEditor(skill, false)}
                                aria-label="Edit skill"
                              >
                                <Edit3 size={13} />
                              </Button>
                              <Button
                                variant="danger"
                                size="icon"
                                onClick={() => setPendingDelete(skill)}
                                aria-label="Delete skill"
                              >
                                <Trash2 size={13} />
                              </Button>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                        <div className="flex flex-wrap items-center gap-1 text-zinc-500">
                          <span>Triggers:</span>
                          {(skill.triggers || []).slice(0, 6).map((t, i) => (
                            <span
                              key={i}
                              className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300"
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => setExpandedId((p) => (p === skill.id ? null : skill.id))}
                          className="inline-flex items-center gap-1 font-mono text-[11px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
                        >
                          {isExpanded ? 'Hide SOP' : 'View SOP'}
                          {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        </button>
                      </div>

                      {isExpanded && (
                        <pre className="max-h-64 overflow-auto rounded border border-zinc-800 bg-[#09090b] p-3 font-mono text-[11px] text-zinc-300 whitespace-pre-wrap">
                          {skill.content}
                        </pre>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={saveSkill} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <FieldLabel>Skill Title *</FieldLabel>
                <Input
                  required
                  placeholder="e.g. Scalping Momentum SOP"
                  value={form.title}
                  onChange={(e) => {
                    const title = e.target.value;
                    setForm((p) => ({
                      ...p,
                      title,
                      ...(!editingId && !p.name
                        ? { name: title.toLowerCase().replace(/[^a-z0-9]+/g, '_') }
                        : {}),
                    }));
                  }}
                />
              </div>
              <div>
                <FieldLabel>Slug ID *</FieldLabel>
                <Input
                  mono
                  required
                  disabled={Boolean(editingId)}
                  placeholder="scalping_momentum"
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                />
              </div>
              <div>
                <FieldLabel>Category</FieldLabel>
                <Select
                  value={form.category}
                  onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
                >
                  <option value="trading">Trading &amp; Signals</option>
                  <option value="research">Market Research</option>
                  <option value="coding">Python &amp; Data</option>
                  <option value="general">General</option>
                </Select>
              </div>
            </div>
            <div>
              <FieldLabel>Short Description</FieldLabel>
              <Input
                placeholder="Describe when and why the agent should invoke this SOP..."
                value={form.description}
                onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
              />
            </div>
            <div>
              <FieldLabel>Auto-Trigger Keywords (comma-separated)</FieldLabel>
              <Input
                mono
                placeholder="scalp, momentum, 15m, breakout"
                value={form.triggers}
                onChange={(e) => setForm((p) => ({ ...p, triggers: e.target.value }))}
              />
            </div>
            <div>
              <FieldLabel>SOP Workflow Instructions (Markdown) *</FieldLabel>
              <Textarea
                rows={9}
                mono
                required
                value={form.content}
                onChange={(e) => setForm((p) => ({ ...p, content: e.target.value }))}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.is_public}
                  onChange={(e) => setForm((p) => ({ ...p, is_public: e.target.checked }))}
                />
                <span>Publish to Public Skill Hub</span>
              </label>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  onClick={() => {
                    setEditingId(null);
                    setForm(EMPTY_FORM);
                    setActiveTab('my_skills');
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={isSubmitting}>
                  {isSubmitting ? 'Saving...' : editingId ? 'Save Changes' : 'Save Skill'}
                </Button>
              </div>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(pendingDelete)}
        title="Delete Skill"
        message={`Delete "${pendingDelete?.title ?? ''}"? This cannot be undone.`}
        confirmLabel="Delete"
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </>
  );
}
