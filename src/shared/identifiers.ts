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

const CHART_URL_RE =
  /(?:\/api\/v1\/sessions\/[a-zA-Z0-9_%-]+\/files\/[a-zA-Z0-9_\-.]+\.png(?:\?[^\s)"'`\]]+)?|\/charts\/(?:[a-zA-Z0-9_-]+\/)?[a-zA-Z0-9_\-.]+\.png)/gi;

/**
 * Extracts unique generated PNG chart URLs (`/api/v1/sessions/.../files/*.png` or `/charts/*.png`)
 * from arbitrary tool/message text.
 */
export function extractChartUrls(text: string): string[] {
  if (!text) return [];
  return Array.from(new Set(text.match(CHART_URL_RE) || []));
}

/**
 * Generates a prefixed collision-resistant short identifier using `crypto.randomUUID()`.
 */
export function generateShortId(prefix: string, length = 14): string {
  const rand =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, length)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`.slice(0, length);
  return `${prefix}_${rand}`;
}
