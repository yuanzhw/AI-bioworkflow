import type {
  JsonValue,
  Recipe,
  RecipeInput,
  RecipeListResponse,
  RecipeScatter,
  RecipeStep,
  Runtime,
  Tool,
  ToolInput,
  ToolListResponse,
  ToolOutput,
  ToolParam,
} from "@/lib/types";

export type RecipeInputRow = {
  name: string;
  type: string;
  description: string | null;
};

export type RecipeStepRow = {
  id: string;
  role: string;
  optional: boolean;
  scatter: RecipeScatter | null;
  allowedTools: string[];
};

export type ToolInputRow = {
  name: string;
  type: string;
  required: boolean;
  description: string | null;
};

export type ToolParamRow = {
  name: string;
  type: string;
  required: boolean;
  defaultValue: string | null;
  minValue: string | null;
  maxValue: string | null;
  choices: string | null;
  description: string | null;
};

export type ToolOutputRow = {
  name: string;
  type: string;
  value: string;
  tags: string[];
  description: string | null;
};

export type ToolSchemaRows = {
  inputs: ToolInputRow[];
  params: ToolParamRow[];
  outputs: ToolOutputRow[];
};

export type RuntimeRows = {
  docker: string | null;
  resources: string[];
};

const RUNTIME_RESOURCE_KEYS = ["cpu", "memory", "disks"] as const;
const KNOWN_RUNTIME_KEYS = new Set<string>(["docker", ...RUNTIME_RESOURCE_KEYS]);

export function formatJsonValue(value: JsonValue): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

function inputRows(inputs: Record<string, RecipeInput>): RecipeInputRow[] {
  return Object.entries(inputs).map(([name, input]) => ({
    name,
    type: input.type,
    description: input.description ?? null,
  }));
}

function stepRows(steps: RecipeStep[]): RecipeStepRow[] {
  return steps.map((step) => ({
    id: step.id,
    role: step.role,
    optional: step.optional,
    scatter: step.scatter ?? null,
    allowedTools: [...step.allowed_tools],
  }));
}

export function toRecipeInputRows(recipe: Pick<Recipe, "required_inputs">): RecipeInputRow[] {
  return inputRows(recipe.required_inputs);
}

export function toRecipeStepRows(recipe: Pick<Recipe, "steps">): RecipeStepRow[] {
  return stepRows(recipe.steps);
}

function toolInputRows(inputs: Record<string, ToolInput>): ToolInputRow[] {
  return Object.entries(inputs).map(([name, input]) => ({
    name,
    type: input.type,
    required: input.required,
    description: input.description ?? null,
  }));
}

function nullableNumber(value: number | null | undefined): string | null {
  return value === undefined || value === null ? null : String(value);
}

function formatChoices(choices: JsonValue[] | null | undefined): string | null {
  if (choices === undefined || choices === null) {
    return null;
  }
  return choices.length === 0 ? "[]" : choices.map(formatJsonValue).join(", ");
}

function toolParamRows(params: Record<string, ToolParam>): ToolParamRow[] {
  return Object.entries(params).map(([name, param]) => ({
    name,
    type: param.type,
    required: param.required,
    defaultValue: param.default === undefined ? null : formatJsonValue(param.default),
    minValue: nullableNumber(param.min),
    maxValue: nullableNumber(param.max),
    choices: formatChoices(param.choices),
    description: param.description ?? null,
  }));
}

function toolOutputRows(outputs: Record<string, ToolOutput>): ToolOutputRow[] {
  return Object.entries(outputs).map(([name, output]) => ({
    name,
    type: output.type,
    value: output.value,
    tags: [...output.tags],
    description: output.description ?? null,
  }));
}

export function toToolSchemaRows(
  tool: Pick<Tool, "inputs" | "params" | "outputs">,
): ToolSchemaRows {
  return {
    inputs: toolInputRows(tool.inputs),
    params: toolParamRows(tool.params),
    outputs: toolOutputRows(tool.outputs),
  };
}

export function toRuntimeRows(runtime: Runtime): RuntimeRows {
  const resources: string[] = [];
  for (const key of RUNTIME_RESOURCE_KEYS) {
    const value = runtime[key];
    if (value !== undefined && value !== null) {
      resources.push(`${key} ${formatJsonValue(value)}`);
    }
  }
  for (const [key, value] of Object.entries(runtime)) {
    if (!KNOWN_RUNTIME_KEYS.has(key) && value !== undefined && value !== null) {
      resources.push(`${key} ${formatJsonValue(value)}`);
    }
  }
  return {
    docker: runtime.docker ?? null,
    resources,
  };
}

export function isCatalogEmpty(
  recipeList: RecipeListResponse | null | undefined,
  toolList: ToolListResponse | null | undefined,
): boolean {
  return (recipeList?.recipes.length ?? 0) === 0 && (toolList?.tools.length ?? 0) === 0;
}
