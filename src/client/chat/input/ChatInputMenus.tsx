import React from 'react';
import { AtSign, BookOpen, Cpu, Plus, Sparkles, X } from 'lucide-react';
import type { SkillItem } from '../../../shared';

export function MentionedSkillChips({
  skills,
  onRemoveSkill,
}: {
  skills: SkillItem[];
  onRemoveSkill: (skillName: string) => void;
}) {
  if (!skills.length) return null;
  return (
    <div className="mb-1.5 flex flex-wrap gap-1.5 px-1">
      {skills.map((skill) => (
        <span
          key={skill.name}
          className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-400"
        >
          <Sparkles size={11} />
          <code className="font-mono">@{skill.name}</code>
          <span className="max-w-36 truncate text-zinc-400">• {skill.title}</span>
          <button
            type="button"
            onClick={() => onRemoveSkill(skill.name)}
            title={`Remove @${skill.name}`}
            aria-label={`Remove @${skill.name}`}
            className="text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <X size={11} />
          </button>
        </span>
      ))}
    </div>
  );
}

export function QuickActionsMenu({
  skills,
  onSelectSkill,
  onTriggerAtSign,
  onOpenSkills,
  onOpenMCP,
}: {
  skills: SkillItem[];
  onSelectSkill: (skill: SkillItem) => void;
  onTriggerAtSign: () => void;
  onOpenSkills?: () => void;
  onOpenMCP?: () => void;
}) {
  const rowCls =
    'flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-900 cursor-pointer';
  return (
    <div className="absolute bottom-[calc(100%+8px)] left-0 z-40 flex w-72 flex-col gap-0.5 rounded-lg border border-zinc-800 bg-[#09090b] p-1.5 shadow-2xl">
      <div className="px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
        Quick Skill (@)
      </div>
      {skills.slice(0, 5).map((skill) => (
        <button
          key={skill.id || skill.name}
          type="button"
          onClick={() => onSelectSkill(skill)}
          className={rowCls}
        >
          <Sparkles size={13} className="shrink-0 text-emerald-400" />
          <div className="min-w-0 flex-1">
            <div className="font-mono text-[11px] font-semibold text-emerald-400">
              @{skill.name}
            </div>
            <div className="truncate text-[11px] text-zinc-500">{skill.title}</div>
          </div>
        </button>
      ))}
      <button type="button" onClick={onTriggerAtSign} className={`${rowCls} text-sky-400`}>
        <AtSign size={14} /> Browse all skills...
      </button>
      <div className="my-1 border-t border-zinc-800" />
      {onOpenSkills && (
        <button type="button" onClick={onOpenSkills} className={rowCls}>
          <BookOpen size={14} className="text-emerald-400" />
          <span>Skill Hub &amp; Studio</span>
        </button>
      )}
      {onOpenMCP && (
        <button type="button" onClick={onOpenMCP} className={rowCls}>
          <Cpu size={14} className="text-zinc-400" />
          <span>Manage MCP Connectors</span>
        </button>
      )}
    </div>
  );
}

export function SkillMentionPopover({
  query,
  skills,
  selectedIndex,
  onHoverIndex,
  onSelectSkill,
  onOpenSkills,
}: {
  query: string;
  skills: SkillItem[];
  selectedIndex: number;
  onHoverIndex: (index: number) => void;
  onSelectSkill: (skill: SkillItem) => void;
  onOpenSkills?: () => void;
}) {
  return (
    <div className="absolute bottom-[calc(100%+8px)] left-0 z-40 w-full max-w-md rounded-lg border border-zinc-800 bg-[#09090b] p-1.5 shadow-2xl">
      <div className="flex items-center justify-between border-b border-zinc-800/80 px-2 py-1.5 text-[11px] text-zinc-400">
        <span className="flex items-center gap-1 font-medium text-zinc-200">
          <AtSign size={12} /> Invoke Skill SOP {query ? `("${query}")` : ''}
        </span>
        <span className="font-mono text-[10px] text-zinc-500">Up/Down • Enter</span>
      </div>
      <div className="max-h-60 overflow-y-auto py-1 space-y-0.5">
        {!skills.length ? (
          <div className="px-3 py-4 text-center text-xs text-zinc-500">
            No skill matches <code>@{query}</code>
          </div>
        ) : (
          skills.map((skill, idx) => (
            <button
              key={skill.id || skill.name}
              type="button"
              onClick={() => onSelectSkill(skill)}
              onMouseEnter={() => onHoverIndex(idx)}
              className={`flex w-full flex-col rounded-md px-2.5 py-1.5 text-left cursor-pointer ${
                idx === selectedIndex ? 'bg-zinc-900' : 'hover:bg-zinc-900/60'
              }`}
            >
              <div className="flex items-center gap-2 text-xs">
                <code className="font-mono font-semibold text-emerald-400">@{skill.name}</code>
                <span className="truncate font-medium text-zinc-200">{skill.title}</span>
                <span className="ml-auto rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                  {skill.category || 'general'}
                </span>
              </div>
              {skill.description && (
                <span className="mt-0.5 truncate text-[11px] text-zinc-500">
                  {skill.description}
                </span>
              )}
            </button>
          ))
        )}
      </div>
      {onOpenSkills && (
        <button
          type="button"
          onClick={onOpenSkills}
          className="flex w-full items-center justify-center gap-1 border-t border-zinc-800/80 pt-1.5 pb-1 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
        >
          <Plus size={13} /> Open Skill Hub
        </button>
      )}
    </div>
  );
}
