export function normalizeUserId(userId?: string): string {
  const clean = typeof userId === 'string' ? userId.trim() : '';
  return clean || 'default';
}

/**
 * Dual-match ownership filter supporting both legacy `user_id` (`username`) and
 * immutable canonical `owner_id` (`user_<hex>`).
 */
export function buildTenantOwnershipFilter(
  userId?: string,
  canonicalUserId?: string
): Record<string, unknown> {
  const effUser = normalizeUserId(userId);
  const canonical = typeof canonicalUserId === 'string' ? canonicalUserId.trim() : '';

  if (canonical && canonical !== effUser) {
    return {
      $or: [{ owner_id: canonical }, { user_id: effUser }, { user_id: canonical }],
    };
  }
  if (effUser === 'default' || canonical === 'user_default') {
    return {
      $or: [{ owner_id: 'user_default' }, { user_id: 'default' }, { user_id: { $exists: false } }],
    };
  }
  return {
    $or: [{ owner_id: effUser }, { user_id: effUser }],
  };
}

export function buildSessionFileFilter(
  sessionId: string,
  userId?: string,
  canonicalUserId?: string
): Record<string, unknown> {
  const effUser = normalizeUserId(userId);
  const canonical = typeof canonicalUserId === 'string' ? canonicalUserId.trim() : '';

  if (canonical && canonical !== effUser) {
    return {
      session_id: sessionId,
      $or: [{ owner_id: canonical }, { user_id: effUser }, { user_id: canonical }],
    };
  }
  if (effUser === 'default' || canonical === 'user_default') {
    return {
      session_id: sessionId,
      $or: [{ owner_id: 'user_default' }, { user_id: 'default' }, { user_id: { $exists: false } }],
    };
  }
  return {
    session_id: sessionId,
    $or: [{ owner_id: effUser }, { user_id: effUser }],
  };
}
