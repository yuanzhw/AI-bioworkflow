# R3C-2 Retrieval Promotion Review

**Decision: Do not promote `hybrid_v1`.** 固定 `k = 60` 的 RRF 改善了 recipe 排序，但在五条
supported query 中丢失了 `lexical_v1` top-8 已召回的显式指定工具。保留 `lexical_v1` 为
默认后端；`vector_v1` 与 `hybrid_v1` 继续作为显式实验后端。本次不改变排序、Catalog、
模型或运行时配置。

## Reproduction

- 评估基于 `e13d9b91138d69c69576a9f4b4e9854bd3694ad4`，使用同一 Approved Catalog
  （5 个 recipes、16 个 tool versions）和同一 [64-query fixture](../tests/fixtures/retrieval_queries.json)
  （56 supported、8 unsupported）。Recipe / tool cutoffs 分别为 3 / 8；Tool Recall@3、@5
  从同一排名计算。Fixture Git blob：`7c384a932b6d1caa1a66e1be0348db68e11983bc`；
  `uv.lock` Git blob：`e2886ab9463036a5b1ba0f22e4b2e62af8976d43`。
- Windows AMD64、Python 3.13.13、CPU；`torch` 2.14.1、`transformers` 5.19.0、
  `sentence-transformers` 5.5.1、`huggingface-hub` 2.2.0。两个 embedding 后端都使用
  `intfloat/multilingual-e5-small` revision `fd1525a9fd15316a2d503bf26ab031a61d056e98`。
- 三方使用同一 Catalog；`vector_v1` 与 `hybrid_v1` 的 vector 分支在全部 64 条记录中共享
  corpus fingerprint `sha256:a0d1e6dde133936d808bf43a4262f5f1e6fc764a89732733298933aa97b490db`
  和 index fingerprint `sha256:740acf494be2862c6851cab51ae89b53506efdc67937eedf9fc273a9da69ec46`。
  Hybrid JSON 与 R3C-1 的本地 smoke JSON 解析后完全一致。

按 [R3B-2 的步骤](r3b-vector-backend-prototype.md) 准备锁定环境和本地模型，从仓库根目录
运行以下命令。模型目录可指向已校验的本地缓存。每次运行生成独立的完整 JSON，保留候选、
rank evidence、family metrics、混淆矩阵和 miss 分类；生成文件保存在 `.cache/`，不提交到 Git。

```powershell
$env:HF_HUB_OFFLINE = '1'
$env:TRANSFORMERS_OFFLINE = '1'
$model = '.cache/models/multilingual-e5-small'
foreach ($backend in @('lexical_v1', 'vector_v1', 'hybrid_v1')) {
    $options = @('--backend', $backend, '--queries', 'tests/fixtures/retrieval_queries.json',
        '--top-k-recipes', '3', '--top-k-tools', '8',
        '--json-output', ".cache/r3c-promotion/$backend.json")
    if ($backend -ne 'lexical_v1') {
        $options += @('--embedding-model-path', $model, '--embedding-device', 'cpu')
    }
    .\.venv\Scripts\python.exe scripts/evaluate_retrieval.py @options
    if ($LASTEXITCODE -ne 0) { throw "Retrieval evaluation failed: $backend" }
}
```

## Aggregate Results

| Metric | Lexical | Vector | Hybrid |
| --- | ---: | ---: | ---: |
| Recipe Recall@1 | 0.8571 | 0.9643 | 0.9286 |
| Recipe Recall@3 | 0.9821 | 1.0000 | 1.0000 |
| Recipe MRR | 0.9137 | 0.9821 | 0.9613 |
| Recipe family top-1 agreement | 0.8750 (49/56) | 0.9643 (54/56) | 0.9286 (52/56) |
| Tool Recall@3 | 0.7128 | 0.7155 | 0.7363 |
| Tool Recall@5 | 0.7973 | 0.8506 | 0.8301 |
| Tool Recall@8 | 0.9158 | 0.9060 | 0.9131 |
| Tool MRR | 0.8549 | 0.9256 | 0.9256 |
| Role Coverage | 0.9134 | 0.9101 | 0.9179 |
| Macro Recipe Recall@1 | 0.8812 | 0.9683 | 0.9396 |
| Macro Tool Recall@5 | 0.7902 | 0.8288 | 0.8109 |
| Planner Context Tool Recall | 1.0000 | 1.0000 | 1.0000 |
| Planner Context Role Coverage | 1.0000 | 1.0000 | 1.0000 |
| Fallback Rate | 0.0156 | 0.0000 | 0.0000 |
| Unsupported Direct-Match Rate | 0.8750 (7/8) | 1.0000 (8/8) | 1.0000 (8/8) |

八个 unsupported 样本单独计数。Lexical 仅对 `unsupported_metagenomics_cn` 触发 fallback，
Vector 和 Hybrid 对它也返回 direct candidates。这是风险信号，不是晋升门槛；未触发回退
也不表示请求受支持。该 fixture 只用于当前 Catalog 的回归评估，不是独立泛化测试集。

## Family Results

各单元格按 **Lexical / Vector / Hybrid** 排列。以下仅列有 supported 样本的 family；
完整 JSON 也保留只有一个 unsupported 样本的 `metagenomics`。

| Family | n | Recipe@1 | Recipe@3 | Tool@3 | Tool@5 | Tool@8 | Role coverage |
| --- | ---: | --- | --- | --- | --- | --- | --- |
| `bulk_rnaseq` | 23 | 0.7391 / 0.9565 / 0.9130 | 0.9565 / 1.0000 / 1.0000 | 0.6275 / 0.6594 / 0.6993 | 0.7333 / 0.8232 / 0.7964 | 0.8522 / 0.8957 / 0.8812 | 0.8464 / 0.9058 / 0.8928 |
| `chipseq` | 7 | 0.8571 / 1.0000 / 1.0000 | 1.0000 / 1.0000 / 1.0000 | 0.4810 / 0.4810 / 0.4810 | 0.6690 / 0.6405 / 0.6405 | 0.8952 / 0.7810 / 0.8381 | 0.8952 / 0.7810 / 0.8381 |
| `scrnaseq` | 14 | 0.9286 / 1.0000 / 0.9286 | 1.0000 / 1.0000 / 1.0000 | 1.0000 / 1.0000 / 1.0000 | 1.0000 / 1.0000 / 1.0000 | 1.0000 / 1.0000 / 1.0000 | 1.0000 / 1.0000 / 1.0000 |
| `variant_calling` | 12 | 1.0000 / 0.9167 / 0.9167 | 1.0000 / 1.0000 / 1.0000 | 0.6764 / 0.6278 / 0.6486 | 0.7583 / 0.8514 / 0.8069 | 0.9514 / 0.8889 / 0.9167 | 0.9514 / 0.8889 / 0.9167 |

Recipe family top-1 混淆矩阵（行是预期 family，列是首位匹配，仍按 Lexical / Vector / Hybrid）：

| Expected family | Bulk RNA-seq | ChIP-seq | scRNA-seq | Variant calling |
| --- | --- | --- | --- | --- |
| `bulk_rnaseq` | 18 / 22 / 21 | 1 / 0 / 1 | 3 / 1 / 1 | 1 / 0 / 0 |
| `chipseq` | 0 / 0 / 0 | 6 / 7 / 7 | 0 / 0 / 0 | 1 / 0 / 0 |
| `scrnaseq` | 1 / 0 / 1 | 0 / 0 / 0 | 13 / 14 / 13 | 0 / 0 / 0 |
| `variant_calling` | 0 / 0 / 0 | 0 / 1 / 1 | 0 / 0 / 0 | 12 / 11 / 11 |

## Explicit Candidate Retention

逐条核对 supported query 的正向指定项与候选列表，匹配 Catalog ID 或明确别名，忽略否定侧
和仅作为输入来源的工具。比较 lexical 已命中的候选是否从同一排名窗口消失，fallback
候选不算命中。表格也列出 Hybrid 相比 Vector 恢复的命中；`miss` 表示未进入 tool top-8。
三个后端之间没有观察到 Lexical 已进入 top-3 的预期 recipe 掉出 top-3。`salmon_index`
在 `rnaseq_salmon_index_only_en` 从首位降至第 2，但仍命中；其退化被单独记录。

| Query | Named tool | Lexical rank | Vector rank | Hybrid rank |
| --- | --- | ---: | ---: | ---: |
| `rnaseq_deg_explicit_tools_en` | `multiqc` | 7 | miss | **miss** |
| `germline_variant_calling_explicit_tools_en` | `samtools` | 6 | miss | **miss** |
| `germline_variant_calling_explicit_tools_en` | `multiqc` | 8 | miss | 8 |
| `germline_variant_calling_cn_mixed` | `samtools` | 8 | miss | **miss** |
| `germline_variant_calling_cn_mixed` | `multiqc` | 7 | miss | 8 |
| `chipseq_peak_calling_explicit_tools_en` | `samtools` | 6 | miss | **miss** |
| `chipseq_peak_calling_cn_mixed` | `samtools` | 8 | miss | **miss** |
| `chipseq_peak_calling_cn_mixed` | `multiqc` | 6 | miss | 7 |

三个英文显式工具样本中，Hybrid 相比 Lexical 都用 `fastp` 替代了另一项显式请求的工具，
因此各自的 Recall@8 仍为 `0.8000`、`0.8333` 和 `0.6000`；总分相等不代表同一工具仍在。
五次显式丢失均被 Planner recipe 上下文补回，但晋升门槛检查的是原始排名，不能由上下文
覆盖率代替。

## Per-Query Regressions

下表按 query ID 对齐，列出两种实验后端相对 Lexical 的降分和原已命中的 expected tool/role
丢失。`R1` 为 Recipe@1（同时导致 recipe MRR 下降）；`T3` / `T5` / `T8` 为 Tool Recall 对应
截断；`TR` 为首个 expected tool 的 reciprocal rank；`RC` 为 Role Coverage。不存在
Recipe@3 或 Planner Context 指标退化。`role` 单列总覆盖率不变但身份变化的情况。

| Query | Vector vs. Lexical | Hybrid vs. Lexical |
| --- | --- | --- |
| `rnaseq_deg_basic_en` | T3, T5 | - |
| `rnaseq_deg_explicit_tools_en` | lost `multiqc`, `quality_control_summary` role | lost `multiqc`, `quality_control_summary` role |
| `rnaseq_deg_no_tool_names_en` | T8; lost `multiqc`, `quality_control_summary` role | - |
| `rnaseq_quality_report_en` | T3 | - |
| `rnaseq_reference_prep_basic_en` | T3 | - |
| `rnaseq_reference_prep_cn_mixed` | T3, TR | - |
| `rnaseq_salmon_index_only_en` | TR | TR |
| `rnaseq_deg_alternative_backends_cn` | T3 | - |
| `germline_variant_calling_explicit_tools_en` | T8, RC; lost `samtools`, `multiqc` | lost `samtools`, `bam_sort_and_index` role |
| `germline_variant_calling_cn_mixed` | T8, RC; lost `samtools`, `multiqc` | T8, RC; lost `samtools` |
| `germline_variant_calling_goal_only_en` | R1, T8, RC; lost `samtools` | R1, T8, RC; lost `samtools` |
| `germline_variant_calling_bam_vcf_outputs_en` | T3 | T3 |
| `cross_family_variant_not_chipseq_en` | TR | - |
| `cross_family_variant_not_rnaseq_en` | T3 | - |
| `chipseq_peak_calling_basic_en` | T5, T8, TR, RC; lost `fastp`, `samtools` | T5, T8, RC; lost `fastp` |
| `chipseq_peak_calling_explicit_tools_en` | lost `samtools`, `bam_sort_and_index` role | lost `samtools`, `bam_sort_and_index` role |
| `chipseq_peak_calling_cn_mixed` | T8, RC; lost `samtools`, `multiqc` | T8, RC; lost `samtools` |

Hybrid 新增的 recipe 首位退化是 `germline_variant_calling_goal_only_en`：预期 recipe 从第 1
降到第 2，首位落入 `chipseq`。反过来，`rnaseq_quality_report_en` 从 Lexical 的 top-3
之外回到 Hybrid 第 3、Vector 第 1。ChIP-seq 的 Tool Recall@5、@8 和 Role Coverage 仍低于
Lexical，尽管总体 Recipe Recall@1 有所提升。

## Gate Verdicts

按 [R3 晋升门槛](r3-retrieval-backend-decision.md#promotion-gates) 判定 `hybrid_v1`：

| Gate | Verdict | Evidence |
| --- | --- | --- |
| 1. Recipe ranking improves | Pass | Recipe Recall@1 `0.8571 → 0.9286`；family agreement `0.8750 → 0.9286`。 |
| 2. Macro floors retained | Pass | Macro Recipe Recall@1 `0.9396 ≥ 0.8812`；Macro Tool Recall@5 `0.8109 ≥ 0.7902`。 |
| 3. Planner Context coverage retained | Pass | Tool Recall / Role Coverage 均为 `1.0000`，56 条 supported query 逐条满足。 |
| 4. No explicit candidate miss regression | **Fail** | 五条查询各丢失一个 Lexical top-8 已召回的显式指定工具，见上表。 |
| 5. Family and query regressions visible | Pass | 三方保留分 family 指标、完整混淆矩阵、逐查询排名和 miss 分类。 |
| 6. Provenance retained | Pass | 核对 192 条对齐记录的候选 ID、版本、顺序、score/reason、tool trust/execution metadata 和 fallback；Hybrid 另保留分支 rank、score、contribution 与 vector fingerprint。 |
| 7. Catalog and compilation boundaries unchanged | Pass | 使用现有 Approved Catalog 校验；Catalog membership、tool metadata、默认后端与结构化 `--input` 编译测试通过。此次仅提交评估文档，不修改编译路径。 |

**不切换默认后端。** 后续若继续探索，优先验证显式指定候选能否留在固定 top-K，并以同一门槛
复测，而不是用扩大 top-K 或只看聚合分数掩盖退化。任何新排序策略和默认切换均另立变更。

门槛 4 的显式工具检查现可用[离线比较脚本](./retrieval-explicit-tool-evaluation.md)
从原始 JSON 逐项复核，并对独立留出样本分开评估。
