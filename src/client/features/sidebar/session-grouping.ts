import type { ChatSession } from '../../../shared';

export function isAutomationSession(session: ChatSession): boolean {
  if (session.automation_slug || session.automation_id || session.automation_name) {
    return true;
  }
  if (typeof session.id === 'string' && session.id.startsWith('auto_')) {
    return true;
  }
  if (typeof session.title === 'string' && session.title.startsWith('⚡')) {
    return true;
  }
  return false;
}

function getAutomationGroupName(session: ChatSession): string {
  if (session.automation_name) return session.automation_name;
  if (session.title && session.title.startsWith('⚡ [')) {
    const match = session.title.match(/⚡\s*\[([^\]]+)\]/);
    if (match && match[1]) return match[1];
  }
  if (session.automation_slug) {
    return session.automation_slug
      .split('-')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }
  if (session.id && session.id.startsWith('auto_')) {
    const parts = session.id.split('_');
    if (parts.length >= 2) {
      return parts[1]
        .split('-')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
    }
  }
  return 'Automations';
}

export function getCleanAutomationSessionTitle(session: ChatSession): string {
  let title = session.title || 'Automation Run';
  title = title.replace(/^⚡\s*\[[^\]]+\]\s*/, '');
  title = title.replace(/^\[(APPROVE|REJECT|APPROVED|REJECTED)\]\s*/i, '');
  return title.trim();
}

export function getSessionDecision(
  session: ChatSession
): 'APPROVE' | 'REJECT' | null {
  if (session.decision) {
    const upper = String(session.decision).toUpperCase();
    if (upper.startsWith('APPROV')) return 'APPROVE';
    if (upper.startsWith('REJECT')) return 'REJECT';
  }
  const match = (session.title || '').match(
    /\[(APPROVE|REJECT|APPROVED|REJECTED)\]/i
  );
  if (match) {
    const upper = match[1].toUpperCase();
    return upper.startsWith('APPROV') ? 'APPROVE' : 'REJECT';
  }
  return null;
}

export interface GroupedSessions {
  automationSessions: ChatSession[];
  automationGroups: Record<string, ChatSession[]>;
  directSessions: ChatSession[];
}

export function partitionAndGroupSessions(
  sessions: ChatSession[],
  searchQuery: string
): GroupedSessions {
  const q = searchQuery.trim().toLowerCase();
  const filtered = q
    ? sessions.filter((s) => (s.title || '').toLowerCase().includes(q))
    : sessions;

  const automationSessions: ChatSession[] = [];
  const directSessions: ChatSession[] = [];
  const automationGroups: Record<string, ChatSession[]> = {};

  for (const session of filtered) {
    if (isAutomationSession(session)) {
      automationSessions.push(session);
      const groupName = getAutomationGroupName(session);
      if (!automationGroups[groupName]) {
        automationGroups[groupName] = [];
      }
      automationGroups[groupName].push(session);
    } else {
      directSessions.push(session);
    }
  }

  return {
    automationSessions,
    automationGroups,
    directSessions,
  };
}
