# AI-bioworkflow 开发与架构指南

本文档用于记录基于 LangGraph 的 WDL 工作流生成系统目录结构与核心设计理念，以供后续开发参考。面向项目评审和使用者的精简入口见 [README](./README.md)、[English overview](./README.en.md) 与 [RNA-seq 案例证据链](./docs/rnaseq-case-study.md)。

当前工程方向是“Workflow IR 编译器 + LLM 辅助规划/修复”，而不是让大模型直接手写最终 WDL。标准 IR 到 WDL 的过程必须保持确定性、可测试。

## 📁 核心目录结构

```text
AI-bioworkflow/
├── .env                  # 环境变量配置（DEEPSEEK_API_KEY等，勿提交至Git）
├── pyproject.toml        # uv 依赖配置文件
├── README.md             # 项目基础说明
├── README.en.md          # 英文公共入口
├── CHANGELOG.md          # 版本变化记录
├── SUPPORT.md            # 支持范围与问题分流
├── DEVELOPMENT.md        # 本开发指南
├── docs/
│   ├── rnaseq-case-study.md # 可追溯的 RNA-seq 公共案例
│   └── workflow-ir.md    # Workflow IR 结构、表达式规则与后端映射规范
│
├── src/                  # 核心源代码目录
│   ├── __init__.py
│   │
│   ├── state.py          # 1. 状态定义：定义 Agent 的全局状态 (WorkflowState)
│   │
│   ├── schema.py         # 2. Workflow IR 的 Pydantic Schema 与兼容转换
│   │
│   ├── analyzer.py       # 3. IR 静态分析：引用、类型、DAG 顺序等检查
│   ├── repairer.py       # 4. IR 保守修复：call 顺序、输出字面量等确定性问题
│   ├── nl_planner.py     # 5. 自然语言需求 -> Recipe Tool Plan
│   │
│   ├── catalog/          # 6. 生信工具目录：工具 schema、YAML 定义与 plan resolver
│   │
│   ├── recipes/          # 7. 分析配方目录：配方 schema 与步骤定义
│   │
│   ├── prompts.py        # 8. 提示词管理：存放自然语言 Planner Prompt 模板
│   │
│   ├── renderers/        # 9. 确定性代码生成器
│   │   ├── wdl.py        # IR -> WDL
│   │   └── templates/
│   │       └── workflow.wdl.j2
│   │
│   ├── tools/            # 10. 工具箱：存放外部工具封装
│   │   ├── __init__.py
│   │   └── validator.py  # WDL validator wrapper
│   │
│   ├── nodes/            # 11. 工作节点：LangGraph 的具体执行工位
│   │   ├── __init__.py
│   │   ├── ir_normalizer.py # 将标准 IR、Legacy JSON 或 Recipe Tool Plan 标准化为 Workflow IR
│   │   ├── analyzer.py   # 调用 IR 静态分析
│   │   ├── repairer.py   # 调用 IR repairer 并记录修复动作
│   │   ├── renderer.py   # 调用 WDL renderer
│   │   └── checker.py    # 调用 WDL validator
│   │
│   └── graph.py          # 12. 核心图纸：组装 nodes 和 tools 的 StateGraph
│
├── tests/                # 单元与集成测试
│   ├── test_tools.py     
│   └── test_graph.py     
│
└── main.py               # 项目入口，负责接收用户输入并触发 workflow
```

## 🧠 核心模块设计理念

1. **状态管理 (`state.py`)**：必须保持强类型。除了 LangGraph 原生的 `messages` 列表，还需要定义好接收前端传入的 `parsed_json`、标准化后的 `workflow_ir`、流转中的 `current_wdl`、`analysis_errors` 和 `validation_message`。
2. **提示词隔离 (`prompts.py`)**：绝对不要将长篇大论的 System Prompt 硬编码在业务逻辑文件中。
3. **IR 优先 (`schema.py`)**：workflow 的调用关系与 task 的定义必须分离。`workflow.steps` 是唯一 canonical call/scatter DAG；`workflow.calls` 仅作为旧输入和序列化输出的只读扁平兼容视图；`tasks` 表达可复用 task 模板。
4. **自然语言只到 Plan (`nl_planner.py`)**：LLM 的职责是把用户需求转成 Recipe Tool Plan，不直接生成 WDL。Planner 失败需要区分 JSON 解析、plan schema、recipe/catalog 校验三类错误，便于调试真实模型输出。
5. **Catalog 先于自由生成 (`catalog/`, `recipes/`)**：常见生信工具、版本、参数、runtime 与配方步骤应沉淀为结构化目录，Planner 可以把 Recipe Tool Plan 解析成标准 IR。
6. **静态分析先于渲染 (`analyzer.py`)**：在生成 WDL 前先检查 task 是否存在、输入是否齐全、上游输出引用是否有效、基础类型是否匹配。
7. **保守修复 (`repairer.py`)**：自动修复只处理可以由 IR 本身确定的问题，例如 call 拓扑顺序和明显漏引号的 File/String 输出字面量；无法确定的错误应保留给人工或后续 LLM repairer。
8. **确定性渲染 (`renderers/`)**：标准 IR 到 WDL 必须由模板或普通代码生成，不应依赖 LLM 的自由文本输出。
9. **工具封装 (`tools/`)**：所有与底层操作系统或第三方生信软件的交互（如调用 `java -jar womtool.jar validate`）都必须封装为独立 Tool，确保生成代码闭环验证。
10. **Catalog 镜像权威来源 (`catalog/`)**：每个 Tool Catalog 条目必须显式声明 `runtime.docker`。编译链路不搜索、不猜测、不联网补全镜像；新增或升级工具时由维护者明确选择镜像并写入 catalog。
11. **辅助脚本镜像化 (`containers/`)**：tximport、DESeq2、MultiQC 等辅助脚本随项目镜像构建进入容器，不作为 WDL 输入，也不内联到 command 中。
12. **渐进式重构**：先保证 Natural Language -> Recipe Tool Plan -> IR -> WDL -> WDL syntax validation 的主链路稳定，再逐步扩展 recipe/tool catalog、可解释错误报告与 LLM repairer。

## Workflow IR 规范

Workflow IR 是本项目的核心编译契约。字段结构、表达式系统、scatter 类型提升、Recipe Tool Plan 到 IR 的转换，以及 IR 到 WDL 1.0 的映射规则，统一维护在：

👉 **[Workflow IR 规范与后端映射](./docs/workflow-ir.md)**

后续新增 IR 数据结构、表达式形式、renderer backend 或 Nextflow 支持时，应先更新该规范，再实现代码与测试。

## 项目展示定位与 Web 产品化目标

本项目同时承担求职作品集项目的职责：展示开发者能够将生物信息学领域知识转化为可解释、可测试、可交付的 AI Agent 工程系统。因此 Web 层不是简单的结果展示壳，而是用于呈现 Agent 决策过程、结构化中间产物、验证闭环和领域可信边界的产品入口。

Web 产品化遵循以下目标：

1. **突出 Agent 工程能力**：页面能够展示从自然语言需求、规划过程、Workflow IR、静态分析/修复到 WDL 校验结果的完整链路，而不是只提供一个返回代码的聊天框。
2. **突出领域建模能力**：通过 recipe、tool catalog、工作流 DAG、运行输出和科学性告警展示生物信息学问题如何被结构化。
3. **突出可解释与可审计性**：关键状态变化、修复动作、错误诊断、候选工具来源和镜像可信等级应能够被记录并在详情页回看。
4. **保留核心编译器独立性**：Web API、CLI 与测试复用相同的 Python 服务层；UI 不侵入 Workflow IR 到 WDL 的确定性编译路径。
5. **控制非核心投入**：W0-W6 已完成可演示的 Agent 工作台、run history、DAG 审阅、失败回放和公开部署收口，不提前引入用户权限、计费、复杂微服务或大规模任务调度基础设施。

## 当前端到端调用链路与编译子图

当前自然语言服务入口已具备 P1 Orchestration Graph 外壳。`plan_and_compile_workflow` 会构造 `OrchestrationState`，运行 `src.orchestration.graph`，先通过 Planner node 生成 Recipe Tool Plan，再由上层 compiler delegate node 调用下层 **Compiler Graph**。`src/graph.py` 仍然是面向结构化输入的 Compiler Graph，结构化调试入口继续绕过自然语言编排层。Run service 的自然语言执行入口也通过 `plan_and_compile_workflow` 获取 planner、orchestration 和 compiler 事件，避免在 API run 层重复手写 Planner 到 Compiler 的编排。

### 当前端到端调用链路

```text
自然语言请求
  ↓
main.py -> workflow_service.plan_and_compile_workflow
  ↓
Orchestration Graph
  ↓
natural_language_planner       # 可替换 Approved Catalog Retriever backend 缩小 prompt context，再生成 Recipe Tool Plan 和 planner trace
  ↓
Recipe Tool Plan
  ↓
compiler_graph delegate
  ↓
Compiler Graph

--input 开发/调试入口
  ↓
Recipe Tool Plan / Workflow IR / Legacy JSON
  ↓
Compiler Graph                 # 不需要 LLM 或 API Key
```

### 当前 Compiler Graph (`src/graph.py`)

```text
START
  ↓
ir_normalizer     # 标准 IR / Legacy JSON / Recipe Tool Plan -> Workflow IR steps
  ↓
analyzer_node    # IR 静态分析
  ↓
renderer_node    # Workflow IR steps/scatter -> WDL
  ↓
checker_node     # WDL syntax validation
  ↓
END

Analyzer / Checker failure recovery：

analyzer_node / checker_node
  ↓
repairer_node       # 始终先尝试确定性修复
  ├─ 内部失败 -> END，并保留 repairer diagnostic
  ├─ 有安全动作 -> analyzer_node -> renderer_node -> checker_node
  └─ 正常完成但无安全动作 -> reviewer_repair
                      ├─ patch 已应用 -> analyzer_node -> renderer_node -> checker_node
                      └─ disabled / rejected / error / budget exhausted -> END
```

`reviewer_repair` 默认禁用，独立预算默认为一次；禁用或缺少 provider 时不会调用
模型。`repair_failure_stage` 显式区分 Analyzer 与 Checker diagnostics；缺少本地 WDL
validator 时直接结束，不进入 deterministic 或 Reviewer repair。

`compile_structured_workflow` 的直接调用和带 `event_callback` 的 Run Service 调用均构建
同一份 Compiler Graph；事件化路径通过 LangGraph task stream 观察节点执行，不再维护
独立的 deterministic-only 编译循环。Run Service 可显式注入已启用的 Reviewer node，
默认仍保持禁用，因此结构化确定性编译不依赖 API key。Reviewer 尝试通过 run events、
named artifacts 和最终 diagnostics 暴露，且不会把 raw provider output 写入持久化记录。

## 已完成的容器管理边界

- [x] **Catalog 镜像权威来源**：正式工具条目显式声明 `runtime.docker`，编译链路不搜索、不猜测、不联网补全镜像。
- [x] **自建工具镜像管理规范初版**：对于需要项目维护脚本的工具，在 `containers/<tool>/<version>/` 管理 Dockerfile、脚本和 smoke test；构建完成后将最终镜像引用写入 Tool Catalog。
- [x] **镜像修订版 tag**：项目维护镜像使用 `<software-version>-rN` tag，例如 `deseq2:1.42.1-r2`。目录版本和 Tool Catalog `version` 字段表示上游软件版本；`image_revision.txt` 表示项目镜像修订号。
- [x] **当前辅助工具镜像**：tximport、DESeq2 与 MultiQC 已具备项目内构建定义，作为 RNA-seq DEG 可执行流程的依赖。

## 已完成的 P0 执行验证边界

- [x] **Execution Backend 抽象**：默认 disabled 后端和 Cromwell REST backend 已落地，测试覆盖 availability、submit、polling、outputs、metadata 与失败语义。
- [x] **Cromwell runner 基线**：独立 Cromwell server 已运行，Docker 与相关执行 backend 已可用。
- [x] **e2e 镜像就绪**：RNA-seq DEG tiny e2e 所需镜像已拉取到 runner 本地。
- [x] **真实 tiny e2e 手动验证**：已通过显式 opt-in 的 Cromwell e2e 入口手动运行真实 RNA-seq tiny workflow。
- [x] **工具执行验证契约**：正式 Tool Catalog 通过 `execution_verification` 独立记录 `unverified`、`smoke-tested` 或 `e2e-validated` 及其 evidence；`catalog-approved` 只表达 Catalog 准入，不再隐含真实执行能力。
- [x] **未验证工具执行策略**：应用层 execution preflight 默认拒绝 `unverified` 工具，只有调用方显式 opt-in 时才允许继续；底层 backend 保持 WDL transport/execution 职责。

P0 后续工作重点不再是证明 runner 能否运行，而是把已验证流程沉淀为便捷检查脚本、可复现验证摘要和更清晰的作品集展示材料。

## 当前开发操作入口

日常开发优先使用以下入口，避免绕过 service、Compiler Graph 或执行后端边界。

| 场景 | 命令 | 说明 |
| --- | --- | --- |
| P0 本地快速检查 | `powershell -ExecutionPolicy Bypass -File scripts\check_p0.ps1` | 运行单测、代表性 RNA-seq WDL 编译和语法校验；不触发真实 e2e。 |
| 结构化编译 | `uv run main.py --input examples/rnaseq_deg_recipe_plan.json --output outputs/rnaseq_deg.wdl` | 直接走确定性 Recipe Tool Plan / IR 编译路径，不需要 API key。 |
| 自然语言规划编译 | `uv run main.py --prompt-file examples/rnaseq_deg_request.txt --output outputs/rnaseq_deg.wdl` | 先生成 Recipe Tool Plan，再进入确定性编译链路；需要 `DEEPSEEK_API_KEY`。 |
| Retrieval baseline | `.\.venv\Scripts\python.exe scripts\evaluate_retrieval.py --backend lexical_v1` | 对 64-query fixture 显式选择 backend 并生成可比较 retrieval metrics；默认仍为 `lexical_v1`。 |
| Hybrid retrieval experiment | `.\.venv\Scripts\python.exe scripts\evaluate_retrieval.py --backend hybrid_v1 --embedding-model-path .cache/models/multilingual-e5-small` | 显式运行固定 RRF 的 lexical/vector fusion；晋升评估未通过，默认仍为 `lexical_v1`。 |
| 本地 API + Web 开发服务 | `powershell -ExecutionPolicy Bypass -File scripts\dev_local.ps1` | 同时启动 FastAPI `127.0.0.1:8010` 与 Next.js `127.0.0.1:3000`，用于本地观察工作台修改结果。 |
| FastAPI 开发服务 | `.\.venv\Scripts\python.exe -m src.api.server` | 默认监听 `127.0.0.1:8010`，避开 Cromwell 的 `8000`。 |
| 真实 Cromwell tiny e2e | `powershell -ExecutionPolicy Bypass -File scripts\check_p0.ps1 -RunE2E -CromwellUrl http://localhost:8000 -WindowsFixtureRoot C:\data\ai-bioworkflow-tiny -CromwellFixtureRoot /data/ai-bioworkflow-runner/tiny` | 显式 opt-in；`check_p0.ps1` 委托 `run_cromwell_tiny_e2e.ps1` 准备 fixture、同步 runner 并运行真实 e2e。 |

GitHub pull request 门禁使用 WOMtool 92 作为 canonical WDL validator，与
Cromwell 92 runner 对齐；生产 API 镜像当前使用的 miniwdl 作为必需的第二实现
兼容检查。完整 job 拓扑、固定版本和本地等价命令见 `docs/ci.md`。

## 未来架构原则（规划中）

后续智能化能力遵循以下总原则：

> LLM 可以扩展规划、审查、检索、诊断和环境准备能力；Workflow IR、正式 Catalog 准入、容器可信等级、确定性渲染和验证闭环必须保持结构化、可审计、可约束。

已确认的设计决策：

1. **Reviewer LLM 只能修改 IR**：Reviewer 可以读取当前 IR、分析错误、WOMtool stderr 和历史修复记录，并输出结构化 IR patch 或候选 IR；不能直接改写最终 WDL、绕过验证或引入未经准入的正式工具。
2. **Bioinfo Reviewer 只告警与建议**：科学性审查节点负责指出缺失步骤、方法学风险和推荐调整，但最终流程方案始终由 Architect Agent 决定。
3. **Resource Agent 只处理资源字段**：该节点仅建议或覆盖 `cpu`、`memory`、`disks` 等资源字段，记录修改理由；不负责镜像选择、工具选择或分析方法选择。
4. **Catalog 内检索优先**：Planner 不必永久读取全量正式工具库；当前自然语言 Planner 已通过可替换的 Approved Catalog Retriever backend 从 approved Catalog 中筛选候选 recipe / tools，再由完整 Catalog 做最终校验。`lexical_v1` 仍是默认 backend。
5. **未知工具先形成 Candidate ToolSpec**：外部检索发现的新工具必须先生成带来源、版本依据、未确认字段和测试状态的候选定义，才能进入镜像构建环节。
6. **临时镜像可服务当前任务**：自动构建并通过最小验证的临时镜像允许在隔离环境内用于当前探索任务，前端必须以文字提示可信等级和风险。
7. **正式 Catalog 只引用已验证 digest**：可复用的正式工具镜像应固定为经过验证的 digest，而不是依赖可变 tag。
8. **GitHub Actions 只负责发布和晋升**：正式镜像推送、provenance / attestation 及 Catalog 准入可由 GitHub Actions 承担；未来的即时构建由专用隔离 builder 承担，避免阻塞用户任务。
9. **IR 到 WDL 保持确定性**：任何新增 Agent 都不替代 renderer，也不允许绕过 Analyzer 与 Checker。
10. **全程可追踪**：检索来源、Agent 建议、IR 修改、资源覆盖、镜像验证和回退结果均应进入任务审计记录。
11. **双层图边界**：上层 Orchestration Graph 承担自然语言与多 Agent 协作，下层 Compiler Graph 接受结构化输入并完成 IR 校验与 WDL 编译；结构化调试入口始终可以绕过上层图直达编译子图。

## 目标智能流程（规划中）

目标架构拆分为两个职责清晰的 LangGraph 图，而不是将所有 LLM 节点直接接到现有编译子图之前。

### Orchestration Graph

```text
用户自然语言 / 文献方法描述
  ↓
Intent Router              # 判断直接规划、文献解析或未知工具扩展路径
  ↓
Architect Agent            # 确定分析目标、步骤与预期输出
  ↓
Bioinfo Reviewer           # 仅给出科学性告警和建议，反馈给 Architect
  ↓
Catalog Tool Retriever     # 在 approved Catalog 内召回候选 recipe / tools
  ↓
Planner / Tool Resolver    # 生成 Recipe Tool Plan，完整 Catalog 最终校验
  ↓
Resource Agent             # 仅补充有来源记录的资源建议或 override
  ↓
Recipe Tool Plan
  ↓
Compiler Graph             # 调用稳定编译子图
```

### Compiler Graph

```text
Recipe Tool Plan / Workflow IR / Legacy JSON
  ↓
IR Normalizer -> Analyzer -> Renderer -> Checker
                   ↑              │
                   └─ Repairer <──┘  # analyzer/checker 失败时触发
  ↓
Validated Workflow IR / WDL / Diagnostic Report
```

编译子图仍保留以下直接入口：

```text
--input / 测试 / 集成调用 -> Compiler Graph
```

### 两层状态与入口边界

| 层级 | 负责的数据与行为 | 不负责的行为 |
| --- | --- | --- |
| Orchestration Graph | 自然语言请求、planner trace、审查告警、检索候选、资源建议、Recipe Tool Plan | 不渲染最终 WDL，不绕过正式 Catalog 校验 |
| Compiler Graph | 结构化输入、Workflow IR、静态分析、受控修复、WDL 渲染、语法验证 | 不负责理解自然语言或自由选择未知工具 |

落地后，CLI 和前端入口遵循以下路由：

- 自然语言输入调用 Orchestration Graph，再将产出的 Recipe Tool Plan 提交给 Compiler Graph。
- `--input`、测试和集成接口继续直接调用 Compiler Graph，保持无 LLM、无 API Key 的确定性编译模式。
- Reviewer LLM 未来可以作为 Compiler Graph 中的受控失败恢复分支接入，但只能修改 IR；IR 到 WDL 的 renderer 仍然保持确定性。

## Web 展示系统技术方案（规划中）

### 技术选型

Web 展示系统与 Agent 核心代码继续保留在同一仓库中，以便 Workflow IR、API 契约、前端可视化和集成测试能够在同一次变更中演进。前端和后端作为独立进程部署，通过 HTTP API 与事件流通信。

| 层级 | 选型 | 在本项目中的职责 |
| --- | --- | --- |
| Agent / Compiler Core | Python + LangGraph + Pydantic + Jinja2 + WOMtool | 维护结构化状态、规划/编译流程、确定性输出和验证闭环 |
| Backend API | FastAPI + Pydantic | 暴露 workflow 创建、查询、catalog 读取、历史详情和事件流接口 |
| 实时状态推送 | Server-Sent Events (SSE) | 将单次 Agent run 的节点状态、诊断与产物更新推送给工作台 |
| 数据持久化 | SQLite（展示版）/ PostgreSQL（部署升级） | 保存 run 摘要、状态事件、结构化产物和错误记录 |
| Frontend | Next.js + TypeScript | 承载介绍站、交互工作台、DAG 视图和历史详情页 |
| UI 与样式 | Tailwind CSS + shadcn/ui | 建立一致、可扩展的产品界面组件 |
| DAG 可视化 | React Flow | 展示 Workflow IR 中 call/scatter steps 的依赖图 |
| 结构化产物展示 | Monaco Editor 或轻量只读代码查看器 | 展示 JSON Plan、Workflow IR 和 WDL，并支持复制/对比 |

第一阶段使用 SSE 而不是 WebSocket：当前主要需求是后端向前端单向推送执行阶段与中间产物，SSE 的实现和调试成本更低。当后续引入运行中人工批准、交互式修订或双向协作时，再评估 WebSocket。

### 系统边界

```text
Next.js Web Application
  ├─ 项目介绍页 / 示例案例
  ├─ Workflow 生成工作台
  ├─ 工作流 DAG 可视化
  └─ Agent 执行历史详情
          │
          │ REST API + SSE
          ▼
FastAPI Application
  ├─ 请求/响应 Schema 与错误映射
  ├─ Run 管理、事件记录与结果查询
  ├─ Recipe / Tool Catalog 查询
  └─ Application Service Layer
          │
          ├─ 自然语言入口 -> Orchestration Graph -> Compiler Graph
          └─ 结构化入口 -------------------------> Compiler Graph
                                                       │
                                                       ▼
                              Workflow IR / WDL / Diagnostics / Artifacts
```

边界约束：

- Next.js 不实现 Agent 编排、Catalog 解析或 WDL 生成逻辑，也不以其 API Route 取代 Python 后端。
- FastAPI 不通过 shell 调用 `main.py`；应抽取可复用的 Python application service，供 CLI 与 API 共同调用。
- `src/schema.py` 与 Workflow IR 规范仍是编译契约权威来源；前端展示模型从公开 API schema 派生或显式同步。
- API 层可以管理 run、流式事件和持久化，但不能绕过 Analyzer、Renderer 与 Checker 直接产生最终 WDL。
- 页面显示的修复、告警、容器可信等级与执行状态必须来自可保存的结构化记录，不能仅依靠前端拼装文案。

### 目标仓库目录

以下目录是在现有核心代码基础上的产品化结构；W0-W5 已覆盖 service、API、工作台、历史详情和 DAG 审阅主路径：

```text
AI-bioworkflow/
├── src/
│   ├── ...                         # 现有 Agent / Compiler 核心模块
│   ├── services/                   # CLI 与 FastAPI 共用的应用服务层
│   │   ├── workflow_service.py     # 创建/编译 workflow run
│   │   └── catalog_service.py      # recipe / tool 查询
│   └── api/
│       ├── app.py                  # FastAPI app factory 与中间件
│       ├── models/                 # 对外请求/响应 DTO
│       └── routes/                 # workflows、runs、catalog、events
├── web/                            # Next.js + TypeScript 前端
│   ├── app/
│   │   ├── page.tsx                # 项目介绍页
│   │   ├── workspace/              # Workflow 生成工作台
│   │   ├── runs/                   # Run 历史列表
│   │   └── runs/[runId]/           # Run 详情、DAG、事件与产物回放
│   ├── components/
│   │   ├── workflow-graph/         # React Flow 图组件
│   │   ├── run/                    # timeline、artifact tabs、failed summary
│   │   └── ui/                     # 共享界面组件
│   └── lib/                        # API client、SSE client 与 TypeScript types
├── tests/
│   ├── ...                         # 现有核心测试
│   └── api/                        # FastAPI contract / integration tests
└── main.py                         # CLI，改为调用 services 层
```

### 页面范围与展示重点

| 页面 | 核心内容 | 招聘展示价值 | 第一版完成标准 |
| --- | --- | --- | --- |
| 项目介绍页 | 问题背景、Agent/Compiler 架构、RNA-seq DEG 示例、技术栈与项目边界 | 快速说明生信经验如何转化为 Agent 产品能力 | 可跳转到预填充示例工作台、run 历史和 API 文档 |
| Workflow 生成工作台 | 自然语言输入、执行阶段流、Plan / IR / WDL 标签页、校验、修复信息和失败摘要 | 展示端到端 Agent 工程链路与可解释输出 | 提交一个示例请求后可实时看到状态、最终校验结果，并进入历史详情 |
| Workflow DAG 审阅 | call/scatter steps、依赖边、输入输出、runtime docker 和结构状态 | 展示结构化建模、领域工作流理解和可视化能力 | 能在 run 详情中从 Workflow IR 渲染 RNA-seq 示例 DAG 并选中节点查看详情 |
| Run 历史详情 | 原始请求、事件时间线、模型/编译步骤、修复动作、产物、诊断与失败回放 | 展示可观测性、审计能力和失败处理意识 | 刷新页面后仍可重看一次成功或失败 run 的关键产物 |

第一版工作台重点呈现的阶段为：

```text
需求输入
  -> Catalog Retrieval
  -> Planner / Recipe Tool Plan
  -> IR Normalizer
  -> Analyzer
  -> Repairer（仅触发时显示）
  -> Renderer
  -> WOMtool Checker
  -> Validated WDL 或 Diagnostic Report
```

### 后端 API 与事件契约

API 第一版围绕“生成并查看一次可解释 workflow run”设计，不直接引入登录、多租户或正式执行集群。

当前持久化 run API 已覆盖 W2-W5 展示需求：API 层接收请求、创建展示级 run 记录，并通过后台任务调用 application service / Compiler Graph。FastAPI 只负责 HTTP 入口、状态查询和 SSE 输出，不实现 planner、catalog resolver、Analyzer、Renderer 或 Checker 逻辑。

本地开发端口约定：

| 服务 | 地址 |
| --- | --- |
| Cromwell server | `http://127.0.0.1:8000` |
| AI-bioworkflow FastAPI | `http://127.0.0.1:8010` |

FastAPI 开发服务通过以下命令启动：

```powershell
.\.venv\Scripts\python.exe -m src.api.server
```

`src.api.server` 默认使用 `127.0.0.1:8010`，避免与 Cromwell 的 `8000` 端口冲突。需要临时覆盖时可设置 `AI_BIOWORKFLOW_API_HOST` 或 `AI_BIOWORKFLOW_API_PORT`。

FastAPI 默认允许本地 Next.js 开发来源 `http://127.0.0.1:3000` 和
`http://localhost:3000` 访问 API。当前端开发服务改用其他端口时，可通过
`AI_BIOWORKFLOW_CORS_ORIGINS` 配置逗号分隔的 allowed origins；配置值会去除首尾空白和末尾 `/`，避免常见本地 URL 写法导致 CORS 不匹配。

W4/W5 Web 界面已接入真实 run 生命周期：`/workspace?example=rnaseq-deg`
默认提交结构化 RNA-seq Recipe Tool Plan 到 `POST /api/compile`，也可切换到自然语言模式调用
`POST /api/runs`。页面会订阅 `GET /api/runs/{run_id}/events` 的 SSE 事件流，轮询
`GET /api/runs/{run_id}` snapshot，并展示同一次 run 的 Catalog Retrieval、Plan、Workflow IR、WDL 和 diagnostics。
`/runs` 读取持久化 run 摘要，`/runs/[runId]` 可回放事件、产物、诊断、失败摘要和基于 Workflow IR 派生的 DAG。DAG 节点状态表达结构审阅语义，不代表真实 workflow call 执行状态。

当前 run API 接口：

| Endpoint | 用途 | 主要返回 |
| --- | --- | --- |
| `POST /api/runs` | 从自然语言需求创建一次 Agent run | `run_id`、初始状态、事件流 URL |
| `POST /api/compile` | 从 Recipe Tool Plan 或 Workflow IR 创建一次确定性编译 run | `run_id`、初始状态、事件流 URL |
| `GET /api/runs` | 分页查询历史 run 摘要 | run 状态、请求摘要、时间戳、诊断计数 |
| `GET /api/runs/{run_id}` | 查询详情页所需的 run 快照 | 请求、状态、Catalog Retrieval、Plan、IR、WDL、诊断、修复记录 |
| `GET /api/runs/{run_id}/events` | 订阅或回放当前 run 的 SSE 事件 | 节点开始/完成/失败、产物更新、最终结果 |
| `GET /api/recipes` | 查询支持的分析配方列表 | recipe 元数据、required inputs 与步骤 |
| `GET /api/recipes/{recipe_id}` | 查询单个分析配方 | recipe 元数据、required inputs 与步骤 |
| `GET /api/tools` | 查询批准的工具目录列表 | tool、版本、runtime、trust status |
| `GET /api/tools/{tool_id}` | 查询单个工具，可通过 `version` query 指定版本 | tool、版本、runtime、trust status |

#### W2 `POST /api/runs` 与 `POST /api/compile` 当前契约

`/api/runs` 是自然语言入口：先由 planner 生成 Recipe Tool Plan，再进入确定性编译链路。

`/api/runs` request body：

```json
{
  "request": "Run bulk RNA-seq differential expression.",
  "planner_model": "deepseek-v4-pro",
  "check": true
}
```

字段说明：

- `request`：必填自然语言需求，API 层会去除首尾空白；空字符串返回 422。
- `planner_model`：可选 planner 模型名；未提供时使用后端默认 planner model。
- `check`：是否执行 WDL syntax validation；默认为 `true`。

`/api/compile` 是结构化输入入口：跳过自然语言 planner，直接把 Recipe Tool Plan、Workflow IR 或 legacy workflow JSON 送入 Compiler Graph。

`/api/compile` request body：

```json
{
  "payload": {},
  "check": true
}
```

两个创建接口成功接收请求后都返回 HTTP 202，响应体使用 `RunAcceptedResponse`：

```json
{
  "run_id": "run_001",
  "status": "created",
  "events_url": "/api/runs/run_001/events"
}
```

请求体 schema 错误仍返回 HTTP 422。Planner、Catalog、Analyzer、Reviewer 或 Checker 阶段失败时，run 本身会进入 `failed` 状态，失败信息写入持久化 diagnostics 和事件流，便于历史页回放。

`GET /api/runs/{run_id}` 返回当前或历史快照：

```json
{
  "run_id": "run_001",
  "status": "succeeded",
  "kind": "structured_compile",
  "request": "Run bulk RNA-seq differential expression.",
  "events_url": "/api/runs/run_001/events",
  "created_at": "2026-06-16T00:00:00Z",
  "updated_at": "2026-06-16T00:00:02Z",
  "completed_at": "2026-06-16T00:00:02Z",
  "artifacts": {
    "catalog_retrieval": null,
    "plan": {},
    "workflow_ir": {},
    "wdl": "version 1.0\n...",
    "extras": {},
    "manifest": [
      {
        "name": "diagnostics",
        "content_type": "application/json",
        "updated_at": "2026-06-16T00:00:02Z"
      },
      {
        "name": "plan",
        "content_type": "application/json",
        "updated_at": "2026-06-16T00:00:01Z"
      },
      {
        "name": "workflow_ir",
        "content_type": "application/json",
        "updated_at": "2026-06-16T00:00:01Z"
      },
      {
        "name": "wdl",
        "content_type": "text/plain",
        "updated_at": "2026-06-16T00:00:02Z"
      }
    ]
  },
  "diagnostics": {
    "analysis_errors": [],
    "analysis_warnings": [],
    "repair_actions": [],
    "validation_message": "WDL syntax validation skipped (--no-check).",
    "is_valid": false,
    "succeeded": true,
    "check_performed": false,
    "reviewer_attempt_count": 0,
    "reviewer_repair_status": null,
    "reviewer_rejection_reason": null,
    "reviewer_diagnostics": [],
    "reviewer_patch_applied": false
  }
}
```

事件采用可持久化的统一 envelope，便于 SSE 实时显示和历史页回放使用同一份数据：

```json
{
  "event_id": "evt_001",
  "run_id": "run_001",
  "sequence": 1,
  "type": "node.completed",
  "node": "analyzer",
  "timestamp": "2026-05-28T12:00:00Z",
  "summary": "Workflow IR static analysis passed.",
  "payload": {
    "stage": "compilation",
    "status": "completed",
    "node": "analyzer"
  }
}
```

事件类型包含：`run.created`、`node.started`、`node.completed`、`node.failed`、
`artifact.updated`、`repair.proposed`、`repair.rejected`、`repair.applied`、
`validation.completed` 和 `run.completed`。Run service 会为事件 payload 补充稳定的
observability 字段，例如 `stage`、`status`、`node`、`artifact_name`、
`artifact_content_type` 和 `error_type`。Reviewer 事件只保存状态、attempt count、failure
stage、是否应用和脱敏 rejection reason；完整的脱敏 request 与 parsed patch 分别保存为
`reviewer_repair_request` 和 `reviewer_ir_patch` named artifacts。DAG 状态由 Workflow IR
结构与 unresolved references 派生。事件和 artifacts 中不保存 API key、raw provider
output、原始模型鉴权信息或其他秘密环境变量。

### 持久化与部署边界

- 本地展示和开发第一版使用 SQLite，保存 run、event、artifact 与 diagnostic 等必要信息，减少环境安装成本。`run_artifacts` 保留 Plan / Workflow IR / WDL 的固定兼容列；`run_artifact_records` 保存按名称索引的通用 artifact manifest 和内容，当前也承载 Reviewer request、parsed patch 和完整 diagnostics，后续新增产物不再扩展固定列。
- 公开部署并需要并发或长期保存历史记录时，迁移到 PostgreSQL；持久化 schema 不应绑定到 SQLite 特有行为。
- Agent 调用与 WDL 生成可以先作为 API 进程内任务运行；真正接入耗时 WDL 执行或容器构建后，再引入任务队列或专门 worker。
- 前端与 API 可以独立部署，但必须基于同一公开 API contract；仓库仍保留为 monorepo，保证演示迭代效率。

### Web 产品化实施里程碑

Web 展示轨道与后续 Multi-Agent 能力路线并行推进，优先让已经具备的核心编译能力形成可演示产品，不等待全部未来 Agent 完成。

| 阶段 | 建设内容 | 主要交付 | 依赖 |
| --- | --- | --- | --- |
| W0 | 抽取 application service 层 | CLI 调用可复用 service；自然语言与结构化编译均有稳定 Python 接口 | 当前 Compiler Graph |
| W1 | FastAPI API 基础 | `POST /api/runs`、`POST /api/compile`、catalog 查询与 API 测试 | W0 |
| W2 | Run 事件与展示级持久化 | SQLite 数据模型、SSE 事件流、成功/失败历史快照 | W1 |
| W3 | Next.js 产品外壳与项目介绍页 | TypeScript/Tailwind/shadcn UI 基础、介绍页、案例入口 | W1 |
| W4 | Workflow 生成工作台 | 结构化示例 / 自然语言 run、SSE 时间线、snapshot 轮询、Plan/IR/WDL/诊断 tabs 与失败态展示 | W2, W3 |
| W5 | DAG 与历史详情 | React Flow 工作流图、run 历史详情和失败/修复回放 | W4 |
| W6 | 部署与作品集打磨 | 在线 demo、示例数据、架构图、截图/录屏、API 文档与 README 导航 | W5 |

截至 W5，最小作品集演示链路已经落地：访问者能够使用预置 RNA-seq 示例触发 run，看到 Agent/Compiler 阶段过程、Workflow IR、DAG、校验后的 WDL、历史回放和失败 run 摘要。W6 负责将这些能力包装成可在简历和项目主页直接访问、快速理解的在线作品。

`W4` 的具体实施范围、任务拆分和验收口径记录在
[W4 Workflow 生成工作台工作拆解](./docs/w4-workbench-plan.md)。

`W5` 的具体实施范围、任务拆分和验收口径记录在
[W5 DAG 与历史详情工作拆解](./docs/w5-dag-history-plan.md)。

`W6` 的具体实施范围、任务拆分和验收口径记录在
[W6 部署与作品集打磨工作拆解](./docs/w6-portfolio-launch-plan.md)。

W0-W5 是求职展示的最小可发布范围；W6 继续补齐在线部署、截图/录屏、架构图和更直接的作品集导航。W6 完成后，前端主线进入 feature freeze：除 bugfix、响应式 polish、文案微调和后续 Agent 能力带来的小型展示增量外，不再继续规划独立的前端功能阶段。

### W0-W6 前端展示面与后续承接边界

当前前端已形成完整的 run workbench 和 replay 体验：

- 首页提供项目入口、核心能力说明和 demo 导航。
- `/workspace` 支持结构化 RNA-seq 示例和自然语言 run 两种模式。
- 工作台调用 FastAPI run API，轮询 run snapshot，并通过 SSE 订阅事件流。
- Run timeline 展示 planner、compiler、artifact update、repair 和 checker 事件。
- Artifact tabs 展示 Catalog Retrieval、Plan、Workflow IR、WDL 和 Diagnostics。
- Catalog Retrieval summary 展示 top recipe、top tools、`score`、`matched_terms`、`matched_fields`、`trust_status` 和 fallback 状态。
- `/runs` 历史列表读取持久化 run 摘要，展示状态、请求摘要、诊断计数和时间戳。
- `/runs/[runId]` 详情页支持刷新后回放 request、events、artifacts、diagnostics 和 Workflow IR DAG。
- `/catalog` 页面读取 `/api/recipes` 和 `/api/tools`，展示 recipe required inputs、steps、scatter、allowed tools，以及 tool inputs、params、outputs、`runtime.docker`、`trust_status` 和 execution verification。
- Workflow DAG 基于 Workflow IR 生成 React Flow 图，支持 workflow inputs、call nodes、scatter groups、outputs 和节点详情。
- 失败 run 摘要能够展示失败状态、diagnostics 和已保存的部分 artifacts。

前端职责边界：

- 前端展示后端 API 和 persisted run artifacts，不生成或修复 Recipe Tool Plan、Workflow IR 或 WDL。
- 页面展示的数据应来自 API snapshot、SSE event 或 persisted artifact，不依赖前端推理拼装状态。
- 工作台和历史详情页应复用 timeline、artifact、diagnostics、DAG 和 failure summary 组件。
- Planner、Catalog、Analyzer、Checker 或未来 Reviewer 的失败都应保留已产生 artifacts，并可在历史详情中回放。

W6 之后，前端不再规划新的独立 W7/W8 产品阶段。后续只作为 backend / Agent 能力的展示承接面，候选增量包括：

- **Retrieval Evaluation Summary**：当 retrieval evaluation 建立后，前端可展示 lexical、vector、hybrid retriever 的指标摘要；指标应来自 eval artifact 或版本化结果，不在前端重新计算。
- **Agent Artifact Display**：Bioinfo Reviewer warnings、Resource Agent suggestions、Reviewer Repair request / patch / rejection / applied summary 等能力落地后，以结构化 artifact 形式进入 UI；前端不展示未脱敏 raw model output，也不改变 Plan、IR 或 WDL。

## Agent 修复闭环与职责边界（规划中）

### 有界反思与自愈

当前确定性 `repairer` 仍作为第一层修复机制。只有在不存在安全、确定的修复动作时，才引入 Reviewer LLM：

```text
Analyzer / WOMtool failure
  ↓
Deterministic Repairer
  ├─ 有安全修复动作 -> 重新分析和验证
  └─ 无安全修复动作 -> Reviewer LLM
                         ↓
                    结构化 IR Patch
                         ↓
              Schema -> Analyzer -> Renderer -> Checker
                         ↓
              成功 / 有限次数重试 / 诊断失败报告
```

Reviewer 修复闭环要求：

- 输入包含当前 Workflow IR、错误分类、stderr、修复历史和可使用的正式 Catalog 上下文。
- 输出必须能以 schema 校验的结构化形式应用到 IR。
- 不得修改 Catalog 镜像来源或使用不存在于批准上下文中的工具。
- 修复轮数有硬上限；最终失败时返回可读的诊断报告，而不是无限循环。

### 分层 Agent 职责

| 组件 | 主要职责 | 明确边界 |
| --- | --- | --- |
| Architect Agent | 从需求确定分析方案、步骤与输出 | 对最终流程方案负责 |
| Bioinfo Reviewer | 审查生物信息学合理性，给出风险告警和建议 | 不直接修改 plan 或 IR |
| Catalog Tool Retriever | 从正式 Catalog 检索候选工具 | 不产生未知工具 |
| Tool Resolver / Planner | 将方案映射到候选 recipe 与 tool | 必须通过完整 Catalog 校验 |
| Resource Agent | 估算并记录资源建议或覆盖 | 不选工具、不选镜像 |
| Reviewer LLM | 处理确定性 repairer 无法解决的 IR 错误 | 只能提出受验证的 IR 修改 |

## Tool Retriever 与外部检索（规划中）

### Approved Catalog Tool Retriever

当正式 Catalog 扩大后，应在传递给 Planner 之前增加内部检索层。检索器只处理已批准工具，以减少 prompt 长度并提升工具选择质量。

推荐演进路径：

1. 定义 `retrieve_tools(query, role, top_k)` 接口和评测样本格式。
2. 先使用工具描述、aliases、recipe role 与现成 embedding 模型建立 baseline。
3. 对每个 Architect 识别的步骤角色分别召回候选工具，而不是只按整段需求查询一次。
4. 置信度不足时扩大候选集或回退完整 Catalog，优先避免漏召回。
5. 当 Catalog 和标注任务积累到足够规模后，再使用 PyTorch / bi-encoder 微调检索器，并按需增加 reranker。

Retriever 影响的是 Planner 的候选上下文，不影响最终准入判断：

```text
Architect roles -> Tool Retriever (approved tools only) -> Planner
                                                     ↓
                                      Full Catalog final validation
```

### External Retrieval 与 Candidate ToolSpec

当请求涉及正式 Catalog 中没有的工具时，外部检索只负责生成候选定义，不能直接写入正式目录。候选定义应基于可信来源，例如官方文档、官方仓库或 Bioconda metadata。

Candidate ToolSpec 至少记录：

- 工具名称、版本和用途。
- 输入、输出、参数与命令行依据。
- 来源 URL 与文档版本信息。
- 需要的镜像构建方式及验证状态。
- 尚未确认的字段、风险和适用范围。

```text
未知工具请求 -> External Retrieval -> Candidate ToolSpec
                                    -> 临时镜像验证 / 当前任务试用
                                    -> 正式准入评估
                                    -> Approved Catalog Tool
```

## 镜像生命周期与自动构建（规划中）

### 可信等级

| 等级 | 含义 | 允许使用范围 |
| --- | --- | --- |
| `catalog-approved` | 正式验证并录入 Catalog，固定 digest | 正式流程与共享复用 |
| `auto-validated` | 自动构建和基本测试通过 | 当前用户或限定复用 |
| `experimental` | 首次自动构建或验证覆盖有限 | 当前探索任务，需提示风险 |
| `rejected` | 构建、测试或策略检查失败 | 不可运行 |

正式 Catalog 中的镜像引用先使用经过 smoke test 的修订版 tag，例如：

```yaml
runtime:
  docker: ghcr.io/yuanzhw/ai-bioworkflow/deseq2:1.42.1-r2
```

当镜像完成发布后审计和 digest 固定，最终目标形式为：

```yaml
runtime:
  docker: ghcr.io/yuanzhw/ai-bioworkflow/deseq2@sha256:<validated-digest>
```

### 热路径与冷路径

正式工具执行使用热路径：

```text
用户任务 -> Approved Catalog Tool -> Validated Image Digest -> Workflow IR -> Execution
```

未知工具或特殊脚本可以使用冷路径完成当前探索性任务：

```text
Candidate ToolSpec
  -> Structured Build Request
  -> Policy Check
  -> Isolated Builder
  -> Smoke Test / Basic Security Check
  -> Temporary Image Digest
  -> Current Task Execution with Trust Notice
```

前端对临时镜像必须提供文字提示，例如：

```text
该步骤使用自动构建的实验性镜像，仅通过基础验证，
尚未进入正式工具目录。结果适合探索性分析，不建议直接用于正式报告。
```

### 构建系统边界

- LLM 只生成结构化 Build Request 或受限模板所需参数，不持有 registry 发布凭证。
- 即时构建未来由专用隔离 builder 完成，支持当前任务不经人工等待即可探索执行。
- GitHub Actions 与 GHCR 用于将具有复用价值的镜像正式发布和晋升，生成 digest 与必要的 provenance / attestation。
- 临时镜像不会自动进入正式 Catalog；晋升需要通过相应准入流程。

## 文献驱动工作流生成（规划中）

系统未来可从论文摘要、方法章节或 supplementary material 中提取分析思路，但不应直接将摘要推断当作可执行事实。建议流程为：

```text
论文内容
  -> Method Extraction Report
  -> Candidate Workflow Blueprint
  -> Bioinfo Reviewer warnings
  -> 缺失信息和置信度说明
  -> Architect 确定方案
  -> Recipe Tool Plan
  -> Workflow IR
```

候选蓝图必须区分文献明确描述的步骤与 AI 推断补充的步骤，并标注缺失的软件版本、参考资源、参数和工具映射依据。

## 两层图迁移步骤（规划中）

1. **明确现状与 API 边界**：将当前 `src/graph.py` 视为 Compiler Graph，保持它接收 Recipe Tool Plan、Workflow IR 和 Legacy JSON 的既有能力。
2. **显式命名编译子图**：后续代码中将编译图暴露为 `compiler_graph` 或等价清晰命名，并为结构化入口补齐回归测试；迁移期间可以保留旧导出别名以减少破坏性修改。
3. **定义 Orchestration State**：为自然语言请求、Planner 结果、Reviewer 告警、Retriever 候选、资源建议和审计记录建立独立状态 schema，避免污染编译状态。
4. **将现有 Natural Language Planner 纳入上层图**：第一版 Orchestration Graph 只需实现 `natural_language_planner -> compiler_graph`，同时保证 `--input` 路径不触发 LLM。
5. **统一 CLI / 前端路由**：自然语言入口改调 Orchestration Graph，结构化入口继续调 Compiler Graph，并移除 `main.py` 中重复的人工编排逻辑。
6. **逐步接入新增 Agent**：在上层图稳定后依次接入 Architect、Bioinfo Reviewer、Tool Retriever 和 Resource Agent；Reviewer LLM 作为编译失败恢复分支单独接入 Compiler Graph。

## Agent 能力分阶段开发路线图（规划中）

本路线描述智能编排、检索和运行环境能力的演进；可演示 Web 产品的建设顺序见上文 `W0` 至 `W6`，两条轨道可以并行推进。

后端 Agent 路线继续遵循当前稳定边界：

- LLM 不直接生成最终 WDL；自然语言 Planner 只输出 Recipe Tool Plan。
- Recipe 和 tool 选择必须通过完整 approved Catalog validation。
- Approved Catalog Retriever 只缩小 planner context，不作为准入边界。
- Workflow IR 是 compiler 内部 canonical model；WDL 由确定性 renderer 生成。
- Analyzer、Repairer、Renderer、Checker 不应被前端、prompt 或 Agent 节点绕过。
- 结构化编译路径不依赖 `DEEPSEEK_API_KEY`。

当前已落地的后端 Agent 基线包括：

- `plan_and_compile_workflow` 通过 Orchestration Graph 串联 planner 和 compiler delegate。
- `compile_structured_workflow` 支持 Recipe Tool Plan、Workflow IR 和 legacy JSON。
- Run service 保存 run、events、artifacts、diagnostics，并支持 SSE replay。
- Planner failure、schema failure、catalog failure、compiler failure 会进入 failed run。
- Deterministic repairer 可处理安全的 IR 修复，例如拓扑顺序和有限 literal 问题。
- Reviewer repair 在 deterministic repair 无安全动作后提供默认一次的有界 IR patch
  尝试；事件化和非事件化服务路径共享同一 Compiler Graph routing。
- Run snapshot 可回放脱敏 Reviewer request、parsed patch、接受或拒绝事件以及最终
  Reviewer diagnostics。
- Execution backend 抽象和 Cromwell backend contract tests 已存在，但不混入默认前端 demo 路径。

| 阶段 | 建设内容 | 主要交付 |
| --- | --- | --- |
| P0 | 稳定现有 Recipe / Catalog / 执行测试 | 可靠的编译、验证、run 记录和执行评测基线 |
| P1 | Compiler Graph 明确化与 Orchestration Graph 外壳 | 自然语言和结构化入口分层，Planner 可在上层图运行 |
| P2 | 有界 Reviewer LLM 与 IR 修复闭环 | 结构化 IR patch、policy validation、diagnostics 和 run artifacts |
| P3 | Architect 与 Bioinfo Reviewer 分层 | 分析方案和科学性告警职责分离，Bioinfo Reviewer 只读输出 warnings |
| P4 | Approved Catalog Tool Retriever 与 RAG 子序列 | approved catalog 内候选工具筛选、prompt 缩减、retrieval trace、查询测试集和检索策略演进 |
| P5 | Resource Agent | 可追踪的 CPU / memory / disk 建议与 override，资源建议不选择工具或镜像 |
| P6 | External Retrieval 与 Candidate ToolSpec | 未知工具发现和候选定义，不自动写入 approved Catalog |
| P7 | On-demand Experimental Container Build | 临时镜像支持当前探索任务 |
| P8 | Validated Container Promotion | GHCR 正式发布及 Catalog digest 准入 |
| P9 | 文献驱动 Workflow Blueprint | 从文献方法提取候选流程 |
| P10 | 完整 Multi-Agent 编排与评测 | 在边界成熟后扩大协作自治程度 |

### P1 实施计划

P1 的目标是明确 Compiler Graph，并建立第一版 Orchestration Graph 外壳，使自然语言入口和结构化入口在代码、服务层、CLI/API 路由和测试中完成分层。P1 不引入完整 Multi-Agent 能力，也不改变 IR 到 WDL 的确定性编译边界。

详细工作拆解、关键契约、验收清单和建议 PR 切分维护在：

👉 **[P1 Orchestration Graph 实施计划](./docs/p1-orchestration-graph-plan.md)**

### P2 实施计划（已完成）

P2 的目标是将 Reviewer LLM 作为受控 IR 修复分支接入 Compiler Graph。Reviewer 只能在确定性 repairer 没有安全修复动作时提出结构化 Workflow IR patch；patch 必须经过 schema、policy、Analyzer、Renderer 和 Checker 验证，不能直接生成 WDL 或绕过 Catalog 与容器准入边界。

P2 已于 2026-08-24 完成。最终实现覆盖 Reviewer contract、patch policy 与 application、
Analyzer / Checker failure routing、独立 attempt budget，以及 run events、named artifacts
和 diagnostics。完整单元测试在 Java 17 与 WOMtool 环境通过；下一工程阶段为 P3。

详细工作拆解、关键契约、验收清单和建议 PR 切分维护在：

👉 **[P2 Reviewer IR 修复闭环实施计划](./docs/p2-reviewer-repair-plan.md)**

### P3 Architect 与 Bioinfo Reviewer

P3 的目标是把分析方案职责和方法学审查职责分开。Architect Agent 负责形成候选分析方案、步骤和预期输出；Bioinfo Reviewer 负责只读审查并输出 warnings，例如缺少 QC、缺少样本分组或 contrast、未说明 transcriptome index / reference resource、MultiQC 汇总输入不足等。

P3 开始实现前，应先形成独立实施计划，明确 Architect 输出契约、Bioinfo Reviewer
只读 warnings schema、Orchestration Graph 路由、run observability 和建议 PR 拆分。

Bioinfo Reviewer 的边界：

- 不直接修改 Recipe Tool Plan 或 Workflow IR。
- 不选择工具、不改 runtime、不生成 WDL。
- warnings 进入 run artifacts，并可被前端展示。
- warnings 默认不阻断确定性编译，除非后续显式引入 policy。

### P4 Approved Catalog Tool Retriever 与 RAG 子序列

P4 的目标是在自然语言 Planner 之前加入 approved catalog 内部检索层。这个检索层只缩小候选 recipe / tool context，并记录召回依据；完整 recipe/catalog validation 仍然使用全量 approved catalog，结构化编译入口也不依赖 retriever。

RAG 开发序列放在 P4 之下维护：

| 子阶段 | 文档 | 目标 |
| --- | --- | --- |
| R1 | [Internal Catalog RAG / Tool Retriever](./docs/r1-internal-catalog-rag-plan.md) | Approved Catalog Retriever MVP、Planner prompt 集成、run artifact 和前端展示 |
| R2 | [Retrieval Evaluation Roadmap](./docs/r2-retrieval-evaluation-roadmap.md) | 查询测试集、Recall@K、MRR、Role Coverage、vector / hybrid retriever 优先级 |
| R3 | [R3C-2 已完成，保留 lexical 默认](./docs/r3-retrieval-backend-decision.md) | 已建立 [document contract](./docs/r3b-catalog-document-contract.md)、[vector prototype](./docs/r3b-vector-backend-prototype.md) 与固定 RRF 的 [hybrid backend](./docs/r3c-hybrid-rrf-backend.md)；[晋升评估](./docs/r3c-retrieval-promotion-review.md) 记录显式工具退化，Hybrid 保持实验状态 |
| R4 | 规划中 | 当 catalog 和标注数据足够后，再评估 reranker 或 embedding fine-tuning |

R3 决策前，项目先按
[Catalog Expansion for RAG Development Plan](./docs/catalog-expansion-rag-plan.md)
依次扩展 ChIP-seq、scRNA-seq 和 variant calling family，建立具有区分度的
跨 family lexical baseline。该计划同时定义 compile-ready 与 execution
verification 的边界，允许暂缓真实 e2e，但不允许用不完整占位条目绕过正式
Tool Catalog 契约。

当前 `bowtie2`、`samtools` 和 `macs2` 已作为 `unverified`、compile-ready
工具进入正式 Catalog；`chipseq_peak_calling` recipe、结构化 example plan 和首次
跨 family retrieval baseline 也已落地。该 recipe 支持单个 paired-end treatment
sample 的 QC、genome alignment、BAM sort/index、narrow peak calling 和 MultiQC
编译路径，代表性 WDL 已通过 WOMtool 92 校验；它不包含 control branch、peak
annotation 或 motif analysis，也未通过真实 ChIP-seq 数据执行验证。

`scanpy_qc_clustering@1.12.3` 也已作为 `unverified`、compile-ready 工具进入正式
Catalog，并带有项目维护的 Python helper、Dockerfile、镜像 revision 和 smoke test
契约。该工具接收单个 filtered 10x feature-barcode HDF5 matrix，覆盖 cell/gene QC、
normalization、highly variable genes、PCA、neighbors、Leiden、UMAP 和 marker ranking。
正式 `scrnaseq_qc_clustering` recipe 和结构化 example plan 已加入，并通过 Resolver、
Analyzer、Renderer 与 WOMtool 92 验证，因此 scRNA-seq QC/clustering family 已达到
compile-ready。该范围不包含 raw FASTQ/Cell Ranger、doublet detection、batch
integration、automatic cell type annotation、trajectory 或 RNA velocity。runtime tag
仍只是仓库构建脚本的发布目标；镜像尚无 build、smoke test 或真实数据执行记录，
`execution_verification` 保持 `unverified`。

`bwa_mem2@2.3`、`bcftools_call@1.24` 和 `bcftools_filter@1.24` 现已作为
`unverified`、compile-ready 工具进入正式 Catalog。BCFtools 按 calling 和 filtering
拆成两个边界明确的能力契约，并复用现有 `samtools@1.24`。正式
`germline_short_variant_calling` recipe 和结构化 example plan 已验证单个 paired-end
样本的 `fastp -> BWA-MEM2 -> samtools -> BCFtools call -> BCFtools filter -> MultiQC`
链路能通过 Resolver、Analyzer、Renderer 和 WOMtool 92，因此 variant calling family
已达到 compile-ready。固定 BioContainers tag 已根据上游 release 与 Quay registry
核实存在，但尚未进行 image pull、smoke test 或真实数据执行，三个工具的
`execution_verification` 均保持 `unverified`。该范围不支持 BAM-only 入口、somatic、
BQSR/VQSR、joint genotyping、CNV/SV 或 long-read calling。

当前 query set 包含 64 条 family-labeled query，覆盖 23 条 supported bulk RNA-seq、
7 条 supported ChIP-seq、14 条 supported scRNA-seq、12 条 supported variant calling
和 8 条 unsupported 负例。16-tool `lexical_v1` checkpoint 的 Recipe Recall@1 / @3
为 `0.8571` / `0.9821`，Tool Recall@5 为 `0.7973`；四个 supported family 的 macro
Recipe Recall@1 / Tool Recall@5 分别为 `0.8812` / `0.7902`，Planner Context Tool
Recall / Role Coverage 仍均为 `1.0000`。Variant calling Recipe Recall@1 为
`1.0000`，但 ChIP-seq/variant 反向 confusion 和 generic QC/reporting query 继续暴露
lexical 对否定侧词汇与共享 role 的排序干扰；Unsupported Direct-Match Rate 也升至
`0.8750`。PR 6 已进一步记录 `0.8750`（49/56）的 top-1 recipe family agreement、
7 条 family confusion、15 条 raw tool miss 和 16 条 raw role miss；后两类均被 recipe
context 完整恢复。R3 因此选择 hybrid-first experiment，并保留 `lexical_v1` 为默认。
R3A 已抽取 `CatalogRetrievalBackend`、显式 backend factory 和受校验调用入口；该入口
在 dispatch 前校验 backend identity、query 和 top-k，并统一约束 approved candidates、
fallback provenance/reason 与 JSON-ready evidence。Planner 与 evaluation 支持 backend
注入，CLI 支持 `--backend`，artifact 通过可选的 versioned `backend_evidence` 为
vector/hybrid provenance 预留空间。R3 随后按 R3B-1 document contract、R3B-2 本地
vector prototype 与离线评估的顺序推进；详细 promotion gates 与 R3A-R3C 顺序见
[R3 Retrieval Backend Decision](./docs/r3-retrieval-backend-decision.md)。
R3B-1 已进一步把 5 个 approved recipes 和 16 个 approved tool versions 转换为 21 个
版本化 documents，并以 canonical JSON 和 SHA-256 固定 corpus fingerprint；document
identity、可检索 sections、Catalog-owned trust/verification metadata 与 JSON 导出由
[R3B Catalog Retrieval Document Contract](./docs/r3b-catalog-document-contract.md) 定义。
R3B-2 已实现显式选择的 `vector_v1`、固定 multilingual E5 model identity、local-only
provider、模型运行时文件 SHA-256 校验、精确 cosine index、index fingerprint 和共享
64-query evaluation 入口；
`sentence-transformers` 只属于可选 `vector` extra，模型下载由独立 prepare 命令显式
触发。Mandatory tests 使用 fake provider，不下载模型。固定真实模型的离线评估将
Recipe Recall@1 从 `0.8571` 提升到 `0.9643`，Tool Recall@5 从 `0.7973` 提升到
`0.8506`，但 Tool Recall@8、Role Coverage 和显式工具 query 存在局部退化；因此
vector-only 不替换默认 backend。R3C-1 已新增显式选择的 `hybrid_v1`，以完整 approved
Catalog 候选池、固定 `k = 60` 的 reciprocal-rank fusion 合并 lexical/vector rank，
保留 lexical explanation、Catalog-owned tool metadata、component rank/score/contribution
与 fallback provenance；mandatory tests 继续注入 fake provider，默认 backend 仍为
`lexical_v1`。R3C-2 已完成固定真实模型的[三方评估](./docs/r3c-retrieval-promotion-review.md)：
Hybrid 改善 recipe 排序，但未通过显式候选保留门槛，因此不切换默认后端。详见
[R3B-2 Vector Backend Prototype](./docs/r3b-vector-backend-prototype.md) 与
[R3C-1 Hybrid Reciprocal-Rank Fusion Backend](./docs/r3c-hybrid-rrf-backend.md)。

R1/R2 仍属于受控 Catalog 内检索，不进入 P6 的未知工具发现边界。外部网页、论文、未知工具和 Candidate ToolSpec 的发现应继续归入 P6。

### P5 Resource Agent

P5 的目标是对 task runtime 资源字段提供可追踪建议。Resource Agent 只处理 CPU、memory、disk 等资源字段，并记录建议依据，例如 tool metadata、sample count、file size hint 或默认 policy。

Resource Agent 的边界：

- 不选择工具。
- 不替换 Docker image。
- 不改变 command template。
- 不改变分析方法。
- Resource suggestion 与 Workflow IR 修改分开记录；如资源字段被覆盖，run artifacts 必须包含理由。

### P6 External Retrieval 与 Candidate ToolSpec

P6 的目标是在 approved Catalog 不覆盖用户请求时，形成候选工具定义，而不是直接引入未知工具。

External Retrieval 的输出应是 Candidate ToolSpec 草案，至少记录工具名称、版本、用途、输入输出、参数、命令依据、来源 URL、未确认字段和验证状态。该草案不自动写入 approved Catalog，不自动替换 container image，也不能绕过 Catalog validation。

## 评测重点（规划中）

| 能力 | 首要指标 |
| --- | --- |
| Planner | valid plan rate、catalog validation pass rate、planner error class distribution |
| Deterministic Repairer | safe repair success rate、false repair rate |
| Reviewer LLM | IR patch accepted rate、post-patch validation pass rate、policy rejection rate、诊断可读性 |
| Bioinfo Reviewer | 高风险缺失步骤召回率、误告警率 |
| Tool Retriever | `Recall@K`、步骤覆盖率、Planner 成功率、prompt token 降幅、回退比例 |
| Resource Agent | OOM reduction、resource over-allocation rate、suggestion traceability |
| Candidate ToolSpec | 字段完整率、来源可追溯率、准入接受率 |
| 临时镜像构建 | 构建成功率、smoke test 通过率、任务首跑等待时间 |
| 文献方法提取 | 显式步骤提取准确率、推断标注准确率、缺失信息识别率 |
