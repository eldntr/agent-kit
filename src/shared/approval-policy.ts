export type ApprovalMode = 'off' | 'side_effects' | 'all';

export interface ToolAnnotationsHint {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface ApprovalPolicyConfig {
  readonly alwaysRequireTools: ReadonlyArray<string>;
  readonly neverRequireTools: ReadonlyArray<string>;
  readonly sideEffectVerbs: ReadonlyArray<string>;
  readonly defaultForUnknownTools: boolean;
}

export const DEFAULT_SIDE_EFFECT_VERBS: ReadonlyArray<string> = [
  'create',
  'write',
  'update',
  'patch',
  'modify',
  'delete',
  'remove',
  'drop',
  'destroy',
  'execute',
  'run',
  'send',
  'post',
  'put',
  'publish',
  'dispatch',
  'trigger',
  'cancel',
  'close',
  'revoke',
];

export const DEFAULT_APPROVAL_POLICY: ApprovalPolicyConfig = {
  alwaysRequireTools: [],
  neverRequireTools: [],
  sideEffectVerbs: DEFAULT_SIDE_EFFECT_VERBS,
  defaultForUnknownTools: false,
};
