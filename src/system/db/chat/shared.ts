export function normalizeUserId(userId?: string): string {
  const clean = typeof userId === 'string' ? userId.trim() : '';
  return clean || 'default';
}

export function buildSessionFileFilter(
  sessionId: string,
  userId?: string
): Record<string, unknown> {
  const effUser = normalizeUserId(userId);
  if (effUser === 'default') {
    return {
      session_id: sessionId,
      $or: [{ user_id: 'default' }, { user_id: { $exists: false } }],
    };
  }
  return {
    session_id: sessionId,
    user_id: effUser,
  };
}
