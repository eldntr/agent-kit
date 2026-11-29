import { useState, useMemo, useCallback, type RefObject } from 'react';
import type { SkillItem } from '../../../../shared';

interface MentionState {
  isOpen: boolean;
  query: string;
  startIndex: number;
  cursorIndex: number;
}

const CLOSED_MENTION: MentionState = {
  isOpen: false,
  query: '',
  startIndex: -1,
  cursorIndex: -1,
};

interface UseSkillMentionParams {
  input: string;
  setInput: (next: string | ((prev: string) => string)) => void;
  availableSkills: SkillItem[];
  textareaRef: RefObject<HTMLTextAreaElement | null>;
}

export function useSkillMention({
  input,
  setInput,
  availableSkills,
  textareaRef,
}: UseSkillMentionParams) {
  const [mentionState, setMentionState] = useState<MentionState>(CLOSED_MENTION);
  const [selectedIndex, setSelectedIndex] = useState(0);

  const focusTextarea = useCallback(() => {
    if (typeof window === 'undefined') return;
    window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  }, [textareaRef]);

  const mentionedSkills = useMemo(() => {
    if (!input || availableSkills.length === 0) return [];
    const matches = [...input.matchAll(/@([a-zA-Z0-9_-]+)/g)].map((m) =>
      m[1].toLowerCase()
    );
    const uniqueNames = [...new Set(matches)];
    return uniqueNames
      .map((name) =>
        availableSkills.find((s) => s.name.toLowerCase() === name)
      )
      .filter((s): s is SkillItem => Boolean(s));
  }, [input, availableSkills]);

  const filteredSkills = useMemo(() => {
    if (!mentionState.isOpen) return [];
    const q = mentionState.query.trim().toLowerCase();
    if (!q) return availableSkills;
    return availableSkills.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.title && s.title.toLowerCase().includes(q)) ||
        (s.category && s.category.toLowerCase().includes(q)) ||
        (s.description && s.description.toLowerCase().includes(q))
    );
  }, [mentionState.isOpen, mentionState.query, availableSkills]);

  const safeSelectedIndex =
    filteredSkills.length > 0 && selectedIndex < filteredSkills.length
      ? selectedIndex
      : 0;

  const checkMentionTrigger = useCallback((text: string, cursorPos: number) => {
    const textBeforeCursor = text.slice(0, cursorPos);
    const match = textBeforeCursor.match(/(?:^|\s)@([a-zA-Z0-9_-]*)$/);
    if (match) {
      const query = match[1];
      const startIndex = textBeforeCursor.lastIndexOf('@');
      setMentionState({
        isOpen: true,
        query,
        startIndex,
        cursorIndex: cursorPos,
      });
      setSelectedIndex(0);
      return true;
    }
    setMentionState((prev) => (prev.isOpen ? CLOSED_MENTION : prev));
    return false;
  }, []);

  const closeMention = useCallback(() => {
    setMentionState((prev) => (prev.isOpen ? CLOSED_MENTION : prev));
  }, []);

  const selectSkillMention = useCallback(
    (skill: SkillItem) => {
      if (mentionState.isOpen && mentionState.startIndex !== -1) {
        const before = input.slice(0, mentionState.startIndex);
        const after = input.slice(mentionState.cursorIndex);
        const inserted = `@${skill.name} `;
        setInput(`${before}${inserted}${after.replace(/^\s+/, '')}`);
        setMentionState(CLOSED_MENTION);
      } else {
        const prefix = input && !input.endsWith(' ') ? `${input} ` : input;
        if (!input.toLowerCase().includes(`@${skill.name.toLowerCase()}`)) {
          setInput(`${prefix}@${skill.name} `);
        }
      }
      focusTextarea();
    },
    [input, mentionState, setInput, focusTextarea]
  );

  const triggerAtSign = useCallback(() => {
    const prefix = input && !input.endsWith(' ') ? `${input} @` : `${input}@`;
    setInput(prefix);
    setMentionState({
      isOpen: true,
      query: '',
      startIndex: prefix.length - 1,
      cursorIndex: prefix.length,
    });
    setSelectedIndex(0);
    focusTextarea();
  }, [input, setInput, focusTextarea]);

  const removeMentionedSkill = useCallback(
    (skillName: string) => {
      const regex = new RegExp(`@${skillName}\\b\\s*`, 'gi');
      setInput((prev) => prev.replace(regex, '').trimStart());
    },
    [setInput]
  );

  return {
    mentionState,
    mentionedSkills,
    filteredSkills,
    selectedIndex: safeSelectedIndex,
    setSelectedIndex,
    checkMentionTrigger,
    closeMention,
    selectSkillMention,
    triggerAtSign,
    removeMentionedSkill,
  };
}
