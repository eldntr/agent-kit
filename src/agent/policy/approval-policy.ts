import {
  type ApprovalMode,
  type ApprovalPolicyConfig,
  DEFAULT_APPROVAL_POLICY,
  DEFAULT_SIDE_EFFECT_VERBS,
  type ToolAnnotationsHint,
} from '../../shared';

export {
  type ApprovalMode,
  type ApprovalPolicyConfig,
  DEFAULT_APPROVAL_POLICY,
  DEFAULT_SIDE_EFFECT_VERBS,
  type ToolAnnotationsHint,
};

export interface ApprovalDecision {
  approved: boolean;
  note?: string;
}

/**
 * Splits a tool identifier across camelCase/PascalCase boundaries and non-alphanumeric separators
 * into lowercase tokens for domain-agnostic verb matching.
 */
export function tokenizeToolName(name: string): string[] {
  const raw = (name || '').trim();
  if (!raw) return [];
  const splitCamel = raw
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
  return splitCamel
    .split(/[^a-zA-Z0-9]+/)
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Performs case-insensitive exact or `*`-glob matching against a candidate tool name.
 */
export function matchesToolPattern(toolName: string, pattern: string): boolean {
  const cleanName = (toolName || '').trim().toLowerCase();
  const cleanPattern = (pattern || '').trim().toLowerCase();
  if (!cleanName || !cleanPattern) return false;
  if (!cleanPattern.includes('*')) {
    return cleanName === cleanPattern;
  }
  const escaped = cleanPattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`, 'i').test(cleanName);
}

function matchesAnyPattern(
  candidates: ReadonlyArray<string>,
  patterns?: ReadonlyArray<string>
): boolean {
  if (!patterns || patterns.length === 0) return false;
  return candidates.some((candidate) =>
    patterns.some((pattern) => matchesToolPattern(candidate, pattern))
  );
}

/**
 * Pure domain policy determining whether executing `toolName` requires interactive approval under `mode`.
 */
export function doesToolRequireApproval(params: {
  toolName: string;
  originalToolName?: string;
  mode: ApprovalMode;
  explicitRequiresApproval?: boolean;
  annotations?: ToolAnnotationsHint;
  trustReadOnlyAnnotation?: boolean;
  policy?: Partial<ApprovalPolicyConfig>;
}): boolean {
  const {
    toolName,
    originalToolName,
    mode,
    explicitRequiresApproval,
    annotations,
    trustReadOnlyAnnotation,
    policy,
  } = params;

  if (mode === 'off') return false;
  if (mode === 'all') return true;

  if (typeof explicitRequiresApproval === 'boolean') {
    return explicitRequiresApproval;
  }

  const candidates = [toolName, originalToolName]
    .map((name) => (name || '').trim())
    .filter(Boolean);

  if (matchesAnyPattern(candidates, policy?.alwaysRequireTools)) {
    return true;
  }

  if (matchesAnyPattern(candidates, policy?.neverRequireTools)) {
    return false;
  }

  if (annotations?.destructiveHint === true || annotations?.readOnlyHint === false) {
    return true;
  }

  if (annotations?.readOnlyHint === true && trustReadOnlyAnnotation === true) {
    return false;
  }

  const verbs =
    policy?.sideEffectVerbs !== undefined ? policy.sideEffectVerbs : DEFAULT_SIDE_EFFECT_VERBS;
  const verbSet = new Set(verbs.map((verb) => (verb || '').trim().toLowerCase()).filter(Boolean));

  if (verbSet.size > 0) {
    for (const candidate of candidates) {
      const tokens = tokenizeToolName(candidate);
      if (tokens.some((token) => verbSet.has(token))) {
        return true;
      }
    }
  }

  return Boolean(policy?.defaultForUnknownTools ?? DEFAULT_APPROVAL_POLICY.defaultForUnknownTools);
}
