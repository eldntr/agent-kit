import { useState, useEffect, useCallback, useMemo } from 'react';
import { skillsApi } from '../../api';
import type { SkillFormValues, SkillItem } from '../../../shared';

export type SkillHubTab = 'hub' | 'my_skills' | 'editor';

const DEFAULT_SOP_TEMPLATE = `<skill name="custom_workflow">
## Workflow SOP
1. Outline the plan in \`manage_todos\`.
2. Gather live data via connected MCP tools (e.g. web search, filesystem, or external APIs).
3. Verify calculations or plots in \`run_python_sandbox\`.
4. Save key facts to \`remember_in_session\` and mark \`manage_todos\` complete.
</skill>`;

const EMPTY_FORM: SkillFormValues = {
  name: '',
  title: '',
  category: 'general',
  description: '',
  triggers: '',
  content: DEFAULT_SOP_TEMPLATE,
  is_public: false,
};

export function useSkillHub({
  isOpen,
  activeUserId,
  activeSkillNames,
  onToggleSkillActive,
}: {
  isOpen: boolean;
  activeUserId: string;
  activeSkillNames: string[];
  onToggleSkillActive: (skillName: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<SkillHubTab>('hub');
  const [hubSkills, setHubSkills] = useState<SkillItem[]>([]);
  const [mySkills, setMySkills] = useState<SkillItem[]>([]);
  const [searchFilter, setSearchFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [expandedSkillId, setExpandedSkillId] = useState<string | null>(null);

  const [editingSkillId, setEditingSkillId] = useState<string | null>(null);
  const [formValues, setFormValues] = useState<SkillFormValues>(EMPTY_FORM);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [pendingDelete, setPendingDelete] = useState<SkillItem | null>(null);

  const fetchSkills = useCallback(async (signal?: AbortSignal) => {
    try {
      const data = await skillsApi.listSkills(signal);
      setHubSkills(data.hub_skills || data.skills || []);
      setMySkills(data.my_skills || []);
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        console.warn('Failed to load skills:', err);
      }
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    fetchSkills(controller.signal);
    return () => controller.abort();
  }, [isOpen, activeUserId, fetchSkills]);

  const filterList = useCallback(
    (list: SkillItem[]) => {
      const q = searchFilter.trim().toLowerCase();
      return list.filter((item) => {
        const matchesCat =
          categoryFilter === 'all' || item.category === categoryFilter;
        const matchesSearch =
          !q ||
          item.title.toLowerCase().includes(q) ||
          item.name.toLowerCase().includes(q) ||
          (item.description || '').toLowerCase().includes(q) ||
          (item.triggers || []).some((t) => t.toLowerCase().includes(q));
        return matchesCat && matchesSearch;
      });
    },
    [categoryFilter, searchFilter]
  );

  const displayedHub = useMemo(() => filterList(hubSkills), [filterList, hubSkills]);
  const displayedMy = useMemo(() => filterList(mySkills), [filterList, mySkills]);

  const openCreate = () => {
    setEditingSkillId(null);
    setFormValues(EMPTY_FORM);
    setErrorMsg('');
    setActiveTab('editor');
  };

  const openEdit = (skill: SkillItem) => {
    setEditingSkillId(skill.id);
    setFormValues({
      name: skill.name,
      title: skill.title,
      category: skill.category || 'general',
      description: skill.description || '',
      triggers: (skill.triggers || []).join(', '),
      content: skill.content || '',
      is_public: Boolean(skill.is_public),
    });
    setErrorMsg('');
    setActiveTab('editor');
  };

  const openCustomize = (skill: SkillItem) => {
    setEditingSkillId(null);
    setFormValues({
      name: `${skill.name}_${activeUserId}`,
      title: `${skill.title} (@${activeUserId})`,
      category: skill.category || 'general',
      description: skill.description || '',
      triggers: (skill.triggers || []).join(', '),
      content: skill.content || '',
      is_public: false,
    });
    setErrorMsg('');
    setActiveTab('editor');
  };

  const cancelEditor = () => {
    setEditingSkillId(null);
    setFormValues(EMPTY_FORM);
    setActiveTab('my_skills');
  };

  const saveSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (
      !formValues.name.trim() ||
      !formValues.title.trim() ||
      !formValues.content.trim()
    ) {
      setErrorMsg('Skill title, slug ID, and SOP content are required.');
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = {
        name: formValues.name.trim().toLowerCase().replace(/\s+/g, '_'),
        title: formValues.title.trim(),
        category: formValues.category,
        description: formValues.description.trim(),
        triggers: formValues.triggers
          .split(',')
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean),
        content: formValues.content.trim(),
        is_public: formValues.is_public,
      };

      const saved = editingSkillId
        ? await skillsApi.updateSkill(editingSkillId, payload)
        : await skillsApi.createSkill(payload);

      if (saved?.name && !activeSkillNames.includes(saved.name)) {
        onToggleSkillActive(saved.name);
      }

      await fetchSkills();
      setEditingSkillId(null);
      setFormValues(EMPTY_FORM);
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
    setErrorMsg('');
    try {
      await skillsApi.deleteSkill(target.id || target.name);
      await fetchSkills();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete skill.');
    }
  };

  return {
    activeTab,
    setActiveTab,
    hubSkillsCount: hubSkills.length,
    mySkillsCount: mySkills.length,
    displayedHub,
    displayedMy,
    searchFilter,
    setSearchFilter,
    categoryFilter,
    setCategoryFilter,
    expandedSkillId,
    setExpandedSkillId,
    editingSkillId,
    formValues,
    setFormValues,
    isSubmitting,
    errorMsg,
    setErrorMsg,
    pendingDelete,
    setPendingDelete,
    openCreate,
    openEdit,
    openCustomize,
    cancelEditor,
    saveSkill,
    confirmDelete,
  };
}
