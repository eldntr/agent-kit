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

type PatternMatcher = (cleanName: string) => boolean;

interface CompiledApprovalPolicy {
  alwaysRequireMatchers: PatternMatcher[];
  neverRequireMatchers: PatternMatcher[];
  verbSet: Set<string>;
  defaultForUnknownTools: boolean;
}

function compilePattern(pattern: string): PatternMatcher | null {
  const cleanPattern = (pattern || '').trim().toLowerCase();
  if (!cleanPattern) return null;
  if (!cleanPattern.includes('*')) {
    return (cleanName) => cleanName === cleanPattern;
  }
  const escaped = cleanPattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  const re = new RegExp(`^${escaped}$`, 'i');
  return (cleanName) => re.test(cleanName);
}

function buildCompiledPolicy(policy?: Partial<ApprovalPolicyConfig>): CompiledApprovalPolicy {
  const verbs =
    policy?.sideEffectVerbs !== undefined ? policy.sideEffectVerbs : DEFAULT_SIDE_EFFECT_VERBS;
  return {
    alwaysRequireMatchers: (policy?.alwaysRequireTools ?? [])
      .map(compilePattern)
      .filter((fn): fn is PatternMatcher => fn !== null),
    neverRequireMatchers: (policy?.neverRequireTools ?? [])
      .map(compilePattern)
      .filter((fn): fn is PatternMatcher => fn !== null),
    verbSet: new Set(verbs.map((verb) => (verb || '').trim().toLowerCase()).filter(Boolean)),
    defaultForUnknownTools: Boolean(
      policy?.defaultForUnknownTools ?? DEFAULT_APPROVAL_POLICY.defaultForUnknownTools
    ),
  };
}

const DEFAULT_COMPILED_POLICY = buildCompiledPolicy();
const compiledPolicyCache = new WeakMap<Partial<ApprovalPolicyConfig>, CompiledApprovalPolicy>();

function getCompiledPolicy(policy?: Partial<ApprovalPolicyConfig>): CompiledApprovalPolicy {
  if (!policy) return DEFAULT_COMPILED_POLICY;
  let compiled = compiledPolicyCache.get(policy);
  if (!compiled) {
    compiled = buildCompiledPolicy(policy);
    compiledPolicyCache.set(policy, compiled);
  }
  return compiled;
}

function matchesAnyCompiled(
  candidates: ReadonlyArray<string>,
  matchers: ReadonlyArray<PatternMatcher>
): boolean {
  if (matchers.length === 0) return false;
  return candidates.some((candidate) => matchers.some((matcher) => matcher(candidate)));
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

  const compiled = getCompiledPolicy(policy);
  const candidates = [toolName, originalToolName]
    .map((name) => (name || '').trim())
    .filter(Boolean);
  const lowerCandidates = candidates.map((name) => name.toLowerCase());

  // Runtime/admin global blocklist (`alwaysRequireTools`) takes precedence over tool-level `requires_approval: false`.
  if (matchesAnyCompiled(lowerCandidates, compiled.alwaysRequireMatchers)) {
    return true;
  }

  if (typeof explicitRequiresApproval === 'boolean') {
    return explicitRequiresApproval;
  }

  if (matchesAnyCompiled(lowerCandidates, compiled.neverRequireMatchers)) {
    return false;
  }

  if (annotations?.destructiveHint === true || annotations?.readOnlyHint === false) {
    return true;
  }

  if (annotations?.readOnlyHint === true && trustReadOnlyAnnotation === true) {
    return false;
  }

  if (compiled.verbSet.size > 0) {
    for (const candidate of candidates) {
      const tokens = tokenizeToolName(candidate);
      if (tokens.some((token) => compiled.verbSet.has(token))) {
        return true;
      }
    }
  }

  return compiled.defaultForUnknownTools;
}
