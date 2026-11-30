export type ToolParamType = 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object';
export type DeclarativeHttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface BuiltInToolParamOverride {
  readonly type?: ToolParamType;
  readonly description?: string;
  readonly required?: boolean;
  readonly enum?: ReadonlyArray<string>;
  readonly default?: string | number | boolean;
}

export interface DeclarativeHttpToolSpec {
  readonly service?: string;
  readonly url?: string;
  readonly method: DeclarativeHttpMethod;
  readonly path?: string;
  readonly query_params?: Readonly<Record<string, string>>;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: unknown;
  readonly timeout_ms?: number;
  readonly response_path?: string;
  readonly limit_param?: string;
  readonly pick_fields?: Readonly<Record<string, string>>;
}

export interface BuiltInToolOverride {
  readonly enabled?: boolean;
  readonly requires_approval?: boolean;
  readonly domain?: string;
  readonly description?: string;
  readonly parameters?: Readonly<Record<string, BuiltInToolParamOverride>>;
  readonly http?: DeclarativeHttpToolSpec;
}

export type BuiltInToolsConfig = Readonly<Record<string, BuiltInToolOverride>>;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Pure helper applying declarative YAML tool overrides (enable/disable, descriptions, domains, HITL).
 */
export function applyToolOverrides<
  T extends {
    name: string;
    description: string;
    parameters: Record<string, any>;
    domain?: string;
    requiresApproval?: boolean;
  },
>(tools: readonly T[], overrides: BuiltInToolsConfig): T[] {
  const out: T[] = [];

  for (const tool of tools) {
    const override = overrides[tool.name];
    if (override?.enabled === false) {
      continue;
    }
    if (!override) {
      out.push(tool);
      continue;
    }

    let nextParameters = tool.parameters;
    if (
      override.parameters &&
      isPlainRecord(tool.parameters) &&
      isPlainRecord(tool.parameters.properties)
    ) {
      const origProps = tool.parameters.properties as Record<string, unknown>;
      let propsChanged = false;
      const nextProps: Record<string, unknown> = { ...origProps };

      for (const [paramName, paramOverride] of Object.entries(override.parameters)) {
        if (
          paramOverride.description &&
          Object.hasOwn(origProps, paramName) &&
          isPlainRecord(origProps[paramName])
        ) {
          nextProps[paramName] = {
            ...origProps[paramName],
            description: paramOverride.description,
          };
          propsChanged = true;
        }
      }

      if (propsChanged) {
        nextParameters = {
          ...tool.parameters,
          properties: nextProps,
        };
      }
    }

    out.push({
      ...tool,
      description: override.description ?? tool.description,
      parameters: nextParameters,
      ...(override.domain !== undefined ? { domain: override.domain } : {}),
      ...(override.requires_approval !== undefined
        ? { requiresApproval: override.requires_approval }
        : {}),
    });
  }

  return out;
}
