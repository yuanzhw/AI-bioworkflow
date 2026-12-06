# Explicit Tool Retention Evaluation

此检查将 [R3 晋升门槛 4](./r3-retrieval-backend-decision.md#promotion-gates) 的**显式工具**
部分自动化。它读取现有离线评估 JSON，不调用模型、不改变检索或 Planner，也不替代
recipe 检查、其他晋升门槛或最终 Catalog 校验。

## Labels

- [历史标注](../tests/fixtures/retrieval_explicit_tools.json) 以 query ID 关联原 64 条
  [评估样本](../tests/fixtures/retrieval_queries.json)，其中 32 条有人工标注。原样本文件及
  Recall@K 标签不变。
- [独立留出集](../tests/fixtures/retrieval_explicit_tools_holdout.json) 包含 8 条中英文样本，
  覆盖别名、子命令、明确否定、仅描述输入来源和不明确的工具提及。它不参与原 64 条指标
  计算，也不用于调优下一轮排序规则。
- `explicit_tools` 记录正向、明确选择或给出的可选工具，使用 Catalog tool ID。一条查询
  给出多个选项时，逐个记录候选，不表示 workflow 必须执行所有选项。工具只作为输入来源、
  通用描述或不明确的提及时，不加入正向标注。名称/别名如何映射由人工标注决定，不由
  比较脚本猜测。
- `negated_tools` 可选，记录明确排除的工具。报告保留其直接候选排名供检查，但不计入
  正向命中或晋升结果。被否定的工具出现在普通排序中，不等于保护策略主动提升了它；
  后续实验需另用保护 provenance 验证是否误提升。

## Gate Semantics

以同一 query ID、文本、支持状态和 family 对齐两份评估，要求相同的 `top_k_tools`。
仅比较评估产物中原始 tool 候选的顺序；tool fallback 列表不计排名，recipe fallback
不影响有效的 tool 排名，Planner 扩充候选也不计入。相同 tool ID 的多个版本取首次
出现的排名，本次不评估版本级约束。

对每个正向指定项分别输出 baseline rank、candidate rank 和结果：

| Outcome | Meaning |
| --- | --- |
| `retained` | 两者都命中；仍在 top-K 的降名次可见，但不算掉出。 |
| `dropped` | baseline 命中，candidate 未命中；任意一项即未通过。 |
| `gained` | 仅 candidate 命中；不能抵消另一项退化。 |
| `missed_by_both` | 两者都未命中；不是相对退化。 |

该判定只覆盖已标注查询。无可比较的 baseline 命中时返回 `not_evaluated`，不误报
`pass`。即使 Recall@8 数值不变，只要命中的候选身份发生丢失，就会报告退化。

## Run The Comparison

先按 [R3C-2 复现步骤](./r3c-retrieval-promotion-review.md#reproduction) 生成三份历史
评估 JSON，再比较任意一个 candidate。输出为机器可读 JSON：

```powershell
.\.venv\Scripts\python.exe scripts/compare_explicit_tool_retention.py `
  --baseline .cache/r3c-promotion/lexical_v1.json `
  --candidate .cache/r3c-promotion/hybrid_v1.json
```

退出码：`0` 表示无显式退化；`1` 表示检测到退化（仍输出完整 JSON）；`2` 表示
不可评估（带 `not_evaluated` JSON）或输入错误（诊断在 stderr）。

评估留出集时，在相同模型和 top-K 配置下用 `evaluate_retrieval.py --queries
tests/fixtures/retrieval_explicit_tools_holdout.json` 分别生成 baseline 与 candidate
产物。比较时为 `--baseline`、`--candidate` 传这两份产物，并添加
`--labels tests/fixtures/retrieval_explicit_tools_holdout.json`，使同一份文件提供查询与
人工标注。不要把历史集与留出集的评估 JSON 直接交叉比较。

## Baseline Results

以 `lexical_v1` 为 baseline，固定 E5 模型和 tool top-8，`hybrid_v1` 在历史集
已有的 62 个显式命中中保留 57 个、丢失 5 个，另新增 5 个命中。丢失项的 ID 与排名
和 [R3C-2 的人工审查](./r3c-retrieval-promotion-review.md#explicit-candidate-retention)
完全一致：一条 bulk RNA-seq 查询丢失 `multiqc`，两条 ChIP-seq 和两条 variant calling
查询丢失 `samtools`。自动判定为 `fail`。默认仍为 `lexical_v1`，本次无排序变更。

| Query set | Candidate | Lexical hits | Retained | Dropped | Gained | Queries with drops |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Historical (64 queries) | `vector_v1` | 62 | 54 | 8 | 5 | 5 |
| Historical (64 queries) | `hybrid_v1` | 62 | 57 | 5 | 5 | 5 |
| Holdout (8 queries) | `vector_v1` | 8 | 7 | 1 | 0 | 1 |
| Holdout (8 queries) | `hybrid_v1` | 8 | 7 | 1 | 0 | 1 |

留出集独立复现了一项同类退化：`holdout_chipseq_named_pair_cn` 中，Lexical 的
`samtools` 排名第 5，Vector 和 Hybrid 均未进入 top-8。这是未改动排序的对照记录，
不用于逐条调优保护规则。
