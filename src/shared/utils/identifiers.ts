const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

/**
 * Validates that an identifier (`sessionId`, `userId`, `slug`, etc.) contains only safe characters
 * with no path separators, dot segments, or control characters.
 */
export function isSafeIdentifier(value: string): boolean {
  const clean = String(value || '').trim();
  return SAFE_ID_RE.test(clean);
}

/**
 * Sanitizes a user- or sandbox-supplied filename and rejects dot segments (`..`, `.`),
 * hidden dotfiles, empty names, or overly long filenames.
 */
export function sanitizeFilename(raw: string): string | null {
  const normalized = String(raw || '')
    .trim()
    .replace(/\\/g, '/');
  const base = normalized.split('/').pop()?.trim() || '';
  if (!base || base === '.' || base === '..' || base.startsWith('.')) {
    return null;
  }
  const safe = base.replace(/[^a-zA-Z0-9_.-]/g, '_');
  if (!safe || safe === '.' || safe === '..' || safe.startsWith('.') || safe.length > 128) {
    return null;
  }
  return safe;
}
