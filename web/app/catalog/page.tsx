import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Container,
  Database,
  RotateCcw,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiDocsUrl, formatApiError, listRecipes, listTools } from "@/lib/api";
import {
  isCatalogEmpty,
  toRecipeInputRows,
  toRecipeStepRows,
  toRuntimeRows,
  toToolSchemaRows,
} from "@/lib/catalog";
import { rnaseqDemoWorkspaceHref } from "@/lib/examples";
import type { Recipe, RecipeListResponse, Tool, ToolListResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Recipe and Tool Catalog",
  description:
    "Inspect the approved recipe, tool schemas, command contracts, runtime containers, and execution-verification boundaries.",
  alternates: {
    canonical: "/catalog",
  },
  openGraph: {
    type: "website",
    title: "Recipe and Tool Catalog",
    description:
      "Inspect the approved recipe, tool schemas, command contracts, runtime containers, and execution-verification boundaries.",
    url: "/catalog",
    images: [
      {
        url: "/og.png",
        width: 1280,
        height: 640,
        alt: "AI-bioworkflow catalog-bound planning to validated WDL",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Recipe and Tool Catalog",
    description:
      "Inspect the approved recipe, tool schemas, command contracts, runtime containers, and execution-verification boundaries.",
    images: ["/og.png"],
  },
};

function formatCatalogError(error: unknown): string {
  console.error("Failed to load catalog.", error);
  return formatApiError(error, "Catalog 暂时无法读取，请确认 FastAPI 服务正在运行后重试。");
}

function verificationBadgeVariant(
  status: Tool["execution_verification"]["status"],
): "secondary" | "outline" {
  return status === "e2e-validated" ? "secondary" : "outline";
}

function RecipeCard({ recipe }: { recipe: Recipe }) {
  const inputs = toRecipeInputRows(recipe);
  const steps = toRecipeStepRows(recipe);

  return (
    <section className="rounded-md border bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Database className="h-5 w-5 flex-none text-primary" />
            <h2 className="text-lg font-semibold">{recipe.name}</h2>
          </div>
          <div className="mt-1 break-all font-mono text-xs text-muted-foreground">{recipe.id}</div>
        </div>
        <Badge variant="secondary">/api/recipes</Badge>
      </div>

      <p className="mt-3 text-sm leading-6 text-muted-foreground">
        {recipe.description || "API 未声明 description。"}
      </p>

      {recipe.aliases.length > 0 ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {recipe.aliases.map((alias) => (
            <Badge key={alias} variant="outline">
              {alias}
            </Badge>
          ))}
        </div>
      ) : null}

      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold">Required inputs</h3>
            <Badge variant="outline">{inputs.length}</Badge>
          </div>
          {inputs.length === 0 ? (
            <p className="mt-3 rounded-md border bg-background p-3 text-sm text-muted-foreground">
              API 未声明 required_inputs。
            </p>
          ) : (
            <div className="mt-3 grid gap-2">
              {inputs.map((input) => (
                <div key={input.name} className="rounded-md border bg-background p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="break-all font-mono text-sm font-semibold">{input.name}</span>
                    <Badge variant="secondary">{input.type}</Badge>
                  </div>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">
                    {input.description ?? "API 未声明 description。"}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold">Steps</h3>
            <Badge variant="outline">{steps.length}</Badge>
          </div>
          {steps.length === 0 ? (
            <p className="mt-3 rounded-md border bg-background p-3 text-sm text-muted-foreground">
              API 未声明 steps。
            </p>
          ) : (
            <div className="mt-3 grid gap-2">
              {steps.map((step, index) => (
                <div key={step.id} className="rounded-md border bg-background p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-primary">
                        {String(index + 1).padStart(2, "0")}
                      </div>
                      <div className="mt-1 break-all font-mono text-sm font-semibold">
                        {step.id}
                      </div>
                      <div className="mt-1 text-xs text-muted-foreground">role: {step.role}</div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Badge variant={step.optional ? "outline" : "secondary"}>
                        {step.optional ? "optional" : "required"}
                      </Badge>
                      {step.scatter ? (
                        <Badge variant="outline">scatter: {step.scatter.id}</Badge>
                      ) : null}
                    </div>
                  </div>

                  {step.scatter ? (
                    <div className="mt-3 rounded-md border border-dashed bg-white p-2 font-mono text-xs text-muted-foreground">
                      scatter {step.scatter.id}: {step.scatter.item} over {step.scatter.over}
                    </div>
                  ) : (
                    <div className="mt-3 text-xs text-muted-foreground">
                      scatter: API 未声明
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="text-xs text-muted-foreground">allowed tools:</span>
                    {step.allowedTools.length === 0 ? (
                      <span className="text-xs text-muted-foreground">API 未声明</span>
                    ) : (
                      step.allowedTools.map((tool) => (
                        <Badge key={tool} variant="outline">
                          {tool}
                        </Badge>
                      ))
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function ToolCard({ tool }: { tool: Tool }) {
  const schema = toToolSchemaRows(tool);
  const runtime = toRuntimeRows(tool.runtime);
  const verification = tool.execution_verification;

  return (
    <section className="rounded-md border bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <ShieldCheck className="h-5 w-5 flex-none text-primary" />
            <h2 className="text-lg font-semibold">{tool.id}</h2>
            <Badge variant="outline">{tool.version}</Badge>
          </div>
          <div className="mt-1 break-all font-mono text-xs text-muted-foreground">
            {tool.id}@{tool.version}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant="secondary">{tool.trust_status}</Badge>
          <Badge variant={verificationBadgeVariant(verification.status)}>
            {verification.status}
          </Badge>
        </div>
      </div>

      <p className="mt-3 text-sm leading-6 text-muted-foreground">
        {tool.description || "API 未声明 description。"}
      </p>

      {tool.aliases.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {tool.aliases.map((alias) => (
            <Badge key={alias} variant="outline">
              {alias}
            </Badge>
          ))}
        </div>
      ) : null}

      {tool.versions.length > 0 ? (
        <div className="mt-3 text-xs text-muted-foreground">
          API versions: {tool.versions.join(", ")}
        </div>
      ) : null}

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <div className="rounded-md border bg-background p-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Container className="h-4 w-4 text-primary" />
            Runtime reference
          </div>
          {runtime.docker ? (
            <div className="mt-2 break-all font-mono text-xs">{runtime.docker}</div>
          ) : (
            <div className="mt-2 text-sm text-muted-foreground">API 未声明 runtime.docker。</div>
          )}
          {runtime.resources.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {runtime.resources.map((resource, index) => (
                <Badge key={`${resource}-${index}`} variant="outline">
                  {resource}
                </Badge>
              ))}
            </div>
          ) : null}
        </div>

        <div className="rounded-md border bg-background p-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <CheckCircle2 className="h-4 w-4 text-primary" />
            Execution verification
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge variant={verificationBadgeVariant(verification.status)}>
              {verification.status}
            </Badge>
          </div>
          {verification.evidence.length > 0 ? (
            <ul className="mt-2 grid gap-1 text-xs text-muted-foreground">
              {verification.evidence.map((item) => (
                <li key={item} className="break-all font-mono">
                  {item}
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-2 text-sm text-muted-foreground">API 未提供 execution evidence。</div>
          )}
        </div>
      </div>

      <div className="mt-5 grid gap-4 xl:grid-cols-3">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold">Inputs</h3>
            <Badge variant="outline">{schema.inputs.length}</Badge>
          </div>
          {schema.inputs.length === 0 ? (
            <p className="mt-3 rounded-md border bg-background p-3 text-sm text-muted-foreground">
              API 未声明 inputs。
            </p>
          ) : (
            <div className="mt-3 grid gap-2">
              {schema.inputs.map((input) => (
                <div key={input.name} className="rounded-md border bg-background p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="break-all font-mono text-sm font-semibold">{input.name}</span>
                    <Badge variant="secondary">{input.type}</Badge>
                  </div>
                  <div className="mt-2 text-xs text-muted-foreground">
                    {input.required ? "required" : "optional"}
                  </div>
                  {input.description ? (
                    <p className="mt-1 text-sm leading-6 text-muted-foreground">
                      {input.description}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold">Params</h3>
            <Badge variant="outline">{schema.params.length}</Badge>
          </div>
          {schema.params.length === 0 ? (
            <p className="mt-3 rounded-md border bg-background p-3 text-sm text-muted-foreground">
              API 未声明 params。
            </p>
          ) : (
            <div className="mt-3 grid gap-2">
              {schema.params.map((param) => (
                <div key={param.name} className="rounded-md border bg-background p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="break-all font-mono text-sm font-semibold">{param.name}</span>
                    <Badge variant="secondary">{param.type}</Badge>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Badge variant="outline">{param.required ? "required" : "optional"}</Badge>
                    {param.defaultValue !== null ? (
                      <Badge variant="outline">default: {param.defaultValue}</Badge>
                    ) : null}
                    {param.minValue !== null ? (
                      <Badge variant="outline">min: {param.minValue}</Badge>
                    ) : null}
                    {param.maxValue !== null ? (
                      <Badge variant="outline">max: {param.maxValue}</Badge>
                    ) : null}
                    {param.choices !== null ? (
                      <Badge variant="outline">choices: {param.choices}</Badge>
                    ) : null}
                  </div>
                  {param.description ? (
                    <p className="mt-2 text-sm leading-6 text-muted-foreground">
                      {param.description}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold">Outputs</h3>
            <Badge variant="outline">{schema.outputs.length}</Badge>
          </div>
          {schema.outputs.length === 0 ? (
            <p className="mt-3 rounded-md border bg-background p-3 text-sm text-muted-foreground">
              API 未声明 outputs。
            </p>
          ) : (
            <div className="mt-3 grid gap-2">
              {schema.outputs.map((output) => (
                <div key={output.name} className="rounded-md border bg-background p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="break-all font-mono text-sm font-semibold">
                      {output.name}
                    </span>
                    <Badge variant="secondary">{output.type}</Badge>
                  </div>
                  <div className="mt-2 break-all font-mono text-xs text-muted-foreground">
                    {output.value}
                  </div>
                  {output.tags.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {output.tags.map((tag) => (
                        <Badge key={tag} variant="outline">
                          {tag}
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                  {output.description ? (
                    <p className="mt-2 text-sm leading-6 text-muted-foreground">
                      {output.description}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export default async function CatalogPage() {
  let recipeList: RecipeListResponse | null = null;
  let toolList: ToolListResponse | null = null;
  let errorMessage: string | null = null;

  try {
    [recipeList, toolList] = await Promise.all([listRecipes(), listTools()]);
  } catch (error) {
    errorMessage = formatCatalogError(error);
  }

  const recipes = recipeList?.recipes ?? [];
  const tools = toolList?.tools ?? [];
  const catalogIsEmpty = isCatalogEmpty(recipeList, toolList);

  return (
    <div className="mx-auto max-w-7xl px-6 py-8 sm:px-8 lg:px-10">
      <Button asChild variant="ghost" className="mb-8 px-0">
        <Link href="/">
          <ArrowLeft className="h-4 w-4" />
          返回首页
        </Link>
      </Button>

      <div className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="max-w-3xl">
          <div className="flex flex-wrap gap-3">
            <Badge variant="secondary">Catalog trust boundary</Badge>
            <Badge variant="outline">Public Catalog API</Badge>
          </div>
          <h1 className="mt-4 text-3xl font-semibold tracking-normal">Recipe 与 Tool Catalog</h1>
          <p className="mt-3 leading-7 text-muted-foreground">
            此页直接读取 <code className="font-mono text-sm">/api/recipes</code> 和{" "}
            <code className="font-mono text-sm">/api/tools</code>{" "}
            返回的公共 Catalog 数据，展示 recipe 输入、步骤、scatter、allowed tools，以及 tool 的
            inputs、params、outputs、runtime container 和 execution verification 状态。页面只做只读展示，不推断、修复或替换任何 Catalog 字段。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href={rnaseqDemoWorkspaceHref}>
              <RotateCcw className="h-4 w-4" />
              运行 RNA-seq 示例
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={apiDocsUrl}>查看 API 契约</Link>
          </Button>
        </div>
      </div>

      {errorMessage ? (
        <section className="rounded-md border border-destructive/40 bg-background p-5">
          <div className="flex items-center gap-2 font-semibold text-destructive">
            <AlertCircle className="h-5 w-5" />
            Catalog 读取失败
          </div>
          <p className="mt-2 break-words text-sm leading-6 text-muted-foreground">
            {errorMessage}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link href="/catalog">
                <RotateCcw className="h-4 w-4" />
                重新加载
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href={apiDocsUrl}>查看 API 文档</Link>
            </Button>
          </div>
        </section>
      ) : catalogIsEmpty ? (
        <section className="rounded-md border bg-background p-6">
          <div className="flex items-center gap-2 font-semibold">
            <Database className="h-5 w-5 text-primary" />
            Catalog API 暂未返回 Recipe 或 Tool
          </div>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
            后端 Catalog 当前没有可展示的 recipe 或 tool 记录。请确认 Catalog 已加载后重新访问此页；页面不会使用静态数组或推断内容填充空缺。
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link href="/catalog">
                <RotateCcw className="h-4 w-4" />
                重新加载
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href={apiDocsUrl}>查看 API 文档</Link>
            </Button>
          </div>
        </section>
      ) : (
        <>
          <div className="mb-6 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            <Badge variant="outline">{recipes.length} 个 Recipe</Badge>
            <Badge variant="outline">{tools.length} 个 Tool</Badge>
            <span>数据来自 /api/recipes 与 /api/tools，不在 Web 层补全 Catalog 定义。</span>
          </div>

          <section>
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-lg font-semibold">
                  <Database className="h-5 w-5 text-primary" />
                  Recipes
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Required inputs、步骤角色、scatter 结构和 allowed tools 均来自 API 返回的 recipe 记录。
                </p>
              </div>
            </div>
            {recipes.length === 0 ? (
              <div className="rounded-md border bg-background p-5 text-sm text-muted-foreground">
                Catalog API 未返回 Recipe 记录。
              </div>
            ) : (
              <div className="grid gap-5">
                {recipes.map((recipe) => (
                  <RecipeCard key={recipe.id} recipe={recipe} />
                ))}
              </div>
            )}
          </section>

          <section className="mt-8">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-lg font-semibold">
                  <Wrench className="h-5 w-5 text-primary" />
                  Tools
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Tool schemas、runtime reference、trust status 和 execution verification 均来自 API 返回的 tool 记录。
                </p>
              </div>
            </div>
            {tools.length === 0 ? (
              <div className="rounded-md border bg-background p-5 text-sm text-muted-foreground">
                Catalog API 未返回 Tool 记录。
              </div>
            ) : (
              <div className="grid gap-5 xl:grid-cols-2">
                {tools.map((tool) => (
                  <ToolCard key={tool.id} tool={tool} />
                ))}
              </div>
            )}
          </section>
        </>
      )}

      <section className="mt-6 rounded-md border bg-white p-5">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Catalog 页面边界</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              页面只展示 Catalog API 的返回值；工具选择、命令模板和容器来源仍由后端 Catalog 约束。
            </p>
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {[
            ["schema", "inputs、outputs、params 和 command templates 都由后端 Catalog 显式定义。"],
            ["runtime", "编译后的 WDL 使用 catalog 声明的 container；Web 层只展示返回的 runtime reference。"],
            ["admission", "trust status 按 API 返回展示；catalog-approved 表示工具已进入正式 Catalog。"],
            ["verification", "执行状态独立显示为 unverified、smoke-tested 或 e2e-validated，并列出 API 返回的 evidence。"],
          ].map(([label, detail]) => (
            <div key={label} className="flex gap-3 rounded-md border bg-background p-4">
              <CheckCircle2 className="mt-0.5 h-5 w-5 flex-none text-primary" />
              <div>
                <div className="font-semibold">{label}</div>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{detail}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
