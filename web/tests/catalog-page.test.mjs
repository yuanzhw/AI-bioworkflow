import assert from "node:assert/strict";
import test from "node:test";

import {
  formatJsonValue,
  isCatalogEmpty,
  toRecipeInputRows,
  toRecipeStepRows,
  toRuntimeRows,
  toToolSchemaRows,
} from "../lib/catalog.ts";

const recipe = {
  id: "rnaseq_differential_expression",
  name: "RNA-seq differential expression",
  description: "Analyze bulk RNA-seq reads and identify differentially expressed genes.",
  aliases: ["RNA-seq DEG"],
  required_inputs: {
    sample_groups: {
      type: "File",
      description: "Sample metadata table with group labels.",
    },
    sample_ids: {
      type: "Array[String]",
      description: "Sample identifiers in the same order as the FASTQ arrays.",
    },
    tx2gene: {
      type: "File",
    },
  },
  steps: [
    {
      id: "qc",
      role: "read_quality_control",
      optional: false,
      scatter: {
        id: "per_sample",
        item: "i",
        over: "range(length(sample_ids))",
      },
      allowed_tools: ["fastp"],
    },
    {
      id: "differential_expression",
      role: "differential_expression",
      optional: false,
      scatter: null,
      allowed_tools: ["deseq2", "edger", "limma_voom"],
    },
    {
      id: "qc_report",
      role: "quality_control_summary",
      optional: true,
      allowed_tools: ["multiqc"],
    },
  ],
};

const tool = {
  id: "fastp",
  version: "1.3.3",
  versions: ["1.3.3"],
  aliases: ["fastq qc"],
  description: "FASTQ quality control and adapter trimming.",
  inputs: {
    r1: {
      type: "File",
      required: true,
      description: "First FASTQ read file.",
    },
    r2: {
      type: "File",
      required: false,
    },
  },
  params: {
    thread: {
      type: "Int",
      required: false,
      default: 4,
      min: 1,
      description: "Worker threads.",
    },
    qualified_quality_phred: {
      type: "Int",
      required: false,
      default: 15,
      min: 0,
      max: 40,
    },
    mode: {
      type: "String",
      required: true,
      default: "auto",
      choices: ["auto", "fast"],
    },
    disabled: {
      type: "Boolean",
      required: false,
      default: false,
    },
    empty_default: {
      type: "String",
      required: false,
      default: "",
    },
    explicit_empty_choices: {
      type: "String",
      required: false,
      choices: [],
    },
  },
  outputs: {
    clean_r1: {
      type: "File",
      value: '"clean_R1.fq.gz"',
      tags: ["multiqc_input"],
      description: "Trimmed R1 reads.",
    },
    html_report: {
      type: "File",
      value: '"fastp.html"',
      tags: [],
    },
  },
  runtime: {
    docker: "quay.io/biocontainers/fastp:1.3.3--h43da1c4_0",
    cpu: 4,
    memory: "8G",
    gpu: 1,
  },
  trust_status: "catalog-approved",
  execution_verification: {
    status: "e2e-validated",
    evidence: ["DEVELOPMENT.md", "docs/test-cases.md"],
  },
};

test("maps recipe inputs without inventing missing descriptions", () => {
  assert.deepEqual(toRecipeInputRows(recipe), [
    {
      name: "sample_groups",
      type: "File",
      description: "Sample metadata table with group labels.",
    },
    {
      name: "sample_ids",
      type: "Array[String]",
      description: "Sample identifiers in the same order as the FASTQ arrays.",
    },
    {
      name: "tx2gene",
      type: "File",
      description: null,
    },
  ]);
});

test("maps recipe steps, allowed tools and scatter structure as declared", () => {
  const steps = toRecipeStepRows(recipe);

  assert.deepEqual(steps, [
    {
      id: "qc",
      role: "read_quality_control",
      optional: false,
      scatter: {
        id: "per_sample",
        item: "i",
        over: "range(length(sample_ids))",
      },
      allowedTools: ["fastp"],
    },
    {
      id: "differential_expression",
      role: "differential_expression",
      optional: false,
      scatter: null,
      allowedTools: ["deseq2", "edger", "limma_voom"],
    },
    {
      id: "qc_report",
      role: "quality_control_summary",
      optional: true,
      scatter: null,
      allowedTools: ["multiqc"],
    },
  ]);

  steps[0].allowedTools.push("mutated");
  assert.deepEqual(recipe.steps[0].allowed_tools, ["fastp"]);
});

test("maps tool inputs, params and outputs without substituting schema fields", () => {
  assert.deepEqual(toToolSchemaRows(tool), {
    inputs: [
      {
        name: "r1",
        type: "File",
        required: true,
        description: "First FASTQ read file.",
      },
      {
        name: "r2",
        type: "File",
        required: false,
        description: null,
      },
    ],
    params: [
      {
        name: "thread",
        type: "Int",
        required: false,
        defaultValue: "4",
        minValue: "1",
        maxValue: null,
        choices: null,
        description: "Worker threads.",
      },
      {
        name: "qualified_quality_phred",
        type: "Int",
        required: false,
        defaultValue: "15",
        minValue: "0",
        maxValue: "40",
        choices: null,
        description: null,
      },
      {
        name: "mode",
        type: "String",
        required: true,
        defaultValue: "auto",
        minValue: null,
        maxValue: null,
        choices: "auto, fast",
        description: null,
      },
      {
        name: "disabled",
        type: "Boolean",
        required: false,
        defaultValue: "false",
        minValue: null,
        maxValue: null,
        choices: null,
        description: null,
      },
      {
        name: "empty_default",
        type: "String",
        required: false,
        defaultValue: "",
        minValue: null,
        maxValue: null,
        choices: null,
        description: null,
      },
      {
        name: "explicit_empty_choices",
        type: "String",
        required: false,
        defaultValue: null,
        minValue: null,
        maxValue: null,
        choices: "[]",
        description: null,
      },
    ],
    outputs: [
      {
        name: "clean_r1",
        type: "File",
        value: '"clean_R1.fq.gz"',
        tags: ["multiqc_input"],
        description: "Trimmed R1 reads.",
      },
      {
        name: "html_report",
        type: "File",
        value: '"fastp.html"',
        tags: [],
        description: null,
      },
    ],
  });
});

test("maps empty tool schema maps to empty row lists", () => {
  assert.deepEqual(toToolSchemaRows({ inputs: {}, params: {}, outputs: {} }), {
    inputs: [],
    params: [],
    outputs: [],
  });
});

test("maps runtime references and resources without inventing a container image", () => {
  assert.deepEqual(toRuntimeRows(tool.runtime), {
    docker: "quay.io/biocontainers/fastp:1.3.3--h43da1c4_0",
    resources: ["cpu 4", "memory 8G", "gpu 1"],
  });

  assert.deepEqual(toRuntimeRows({}), {
    docker: null,
    resources: [],
  });

  assert.deepEqual(toRuntimeRows({ cpu: 0, disks: "100G" }), {
    docker: null,
    resources: ["cpu 0", "disks 100G"],
  });
});

test("detects an empty catalog only when both API lists have no records", () => {
  assert.equal(isCatalogEmpty({ recipes: [] }, { tools: [] }), true);
  assert.equal(isCatalogEmpty({ recipes: [recipe] }, { tools: [] }), false);
  assert.equal(isCatalogEmpty({ recipes: [] }, { tools: [tool] }), false);
  assert.equal(isCatalogEmpty(null, { tools: [] }), true);
});

test("formats JSON display values without dropping falsy values", () => {
  assert.equal(formatJsonValue("auto"), "auto");
  assert.equal(formatJsonValue(0), "0");
  assert.equal(formatJsonValue(false), "false");
  assert.equal(formatJsonValue(null), "null");
  assert.equal(formatJsonValue([1, "two"]), '[1,"two"]');
});
