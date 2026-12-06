import json
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
from pathlib import Path

from scripts.compare_explicit_tool_retention import (
    DEFAULT_LABELS,
    compare_explicit_tool_retention,
    main,
)
from src.catalog.loader import load_tool_catalog
from src.catalog.retrieval_eval import evaluate_retrieval_queries, load_retrieval_queries
from src.recipes.loader import load_recipe_catalog

FIXTURES = Path(__file__).parent / "fixtures"
BASELINE_FIXTURE = FIXTURES / "retrieval_queries.json"
HOLDOUT_FIXTURE = FIXTURES / "retrieval_explicit_tools_holdout.json"


def artifact(strategy, *queries, cutoff=8):
    return {"strategy": strategy, "top_k_tools": cutoff, "queries": list(queries)}


def query(query_id, tools, *, tool_fallback=False):
    return {
        "id": query_id,
        "query": f"Example query: {query_id}",
        "supported": True,
        "workflow_family": "bulk_rnaseq",
        "retrieved_tools": tools,
        "tool_fallback_used": tool_fallback,
        "planner_context_tools": ["fastp", "multiqc", "samtools"],
    }


class ExplicitToolRetentionTests(unittest.TestCase):
    def test_detects_a_swap_even_when_the_number_of_hits_is_unchanged(self):
        baseline = artifact("lexical_v1", query("sample", ["fastp", "multiqc"]))
        candidate = artifact("hybrid_v1", query("sample", ["samtools", "fastp"]))
        labels = [{"id": "sample", "explicit_tools": ["multiqc", "samtools"]}]

        report = compare_explicit_tool_retention(baseline, candidate, labels)

        self.assertEqual(report["status"], "fail")
        self.assertEqual(report["baseline_hit_count"], 1)
        self.assertEqual(report["regression_query_count"], 1)
        self.assertEqual(report["counts"], {
            "retained": 0, "dropped": 1, "gained": 1, "missed_by_both": 0,
        })
        self.assertEqual(report["queries"][0]["explicit_tools"], [
            {"tool_id": "multiqc", "baseline_rank": 2, "candidate_rank": None, "outcome": "dropped"},
            {"tool_id": "samtools", "baseline_rank": None, "candidate_rank": 1, "outcome": "gained"},
        ])

    def test_aligns_queries_by_id_and_uses_the_earliest_tool_rank(self):
        baseline = artifact("lexical_v1", query("q1", ["multiqc"]), query("q2", ["fastp"]))
        candidate = artifact(
            "hybrid_v1",
            query("q2", ["fastp"]),
            query("q1", ["fastp", "multiqc", "multiqc"]),
        )
        labels = [{"id": "q1", "explicit_tools": ["multiqc"]}]

        report = compare_explicit_tool_retention(baseline, candidate, labels)

        self.assertEqual(report["status"], "pass")
        self.assertEqual(report["query_count"], 2)
        self.assertEqual(report["labeled_query_count"], 1)
        self.assertEqual(report["queries"][0]["explicit_tools"][0], {
            "tool_id": "multiqc", "baseline_rank": 1, "candidate_rank": 2, "outcome": "retained",
        })

    def test_excludes_tool_fallback_but_not_recipe_fallback(self):
        left = query("sample", ["samtools"])
        left["recipe_fallback_used"] = True
        right = query("sample", ["samtools"], tool_fallback=True)
        labels = [{"id": "sample", "explicit_tools": ["samtools"]}]

        report = compare_explicit_tool_retention(
            artifact("lexical_v1", left), artifact("hybrid_v1", right), labels
        )

        self.assertEqual(report["status"], "fail")
        self.assertEqual(report["queries"][0]["explicit_tools"][0]["baseline_rank"], 1)
        self.assertIsNone(report["queries"][0]["explicit_tools"][0]["candidate_rank"])

    def test_negated_and_ambiguous_labels_are_not_positive_hits(self):
        baseline = artifact("lexical_v1", query("sample", ["fastp"]))
        candidate = artifact("hybrid_v1", query("sample", ["fastp", "multiqc"]))
        labels = [{"id": "sample", "explicit_tools": [], "negated_tools": ["multiqc"]}]

        report = compare_explicit_tool_retention(baseline, candidate, labels)

        self.assertEqual(report["status"], "not_evaluated")
        self.assertEqual(report["baseline_hit_count"], 0)
        self.assertEqual(report["regression_query_count"], 0)
        self.assertEqual(report["queries"][0]["negated_tools"], [
            {"tool_id": "multiqc", "baseline_rank": None, "candidate_rank": 2},
        ])

    def test_no_baseline_hit_is_not_a_pass(self):
        baseline = artifact("lexical_v1", query("sample", ["samtools"], tool_fallback=True))
        candidate = artifact("hybrid_v1", query("sample", ["samtools"]))

        report = compare_explicit_tool_retention(
            baseline, candidate, [{"id": "sample", "explicit_tools": ["samtools", "multiqc"]}]
        )

        self.assertEqual(report["status"], "not_evaluated")
        self.assertEqual(report["counts"]["gained"], 1)
        self.assertEqual(report["counts"]["missed_by_both"], 1)

    def test_rejects_incomparable_artifacts(self):
        baseline = artifact("lexical_v1", query("sample", ["multiqc"]))
        labels = [{"id": "sample", "explicit_tools": ["multiqc"]}]
        changed_text = {**query("sample", ["multiqc"]), "query": "Different query"}
        invalid_fallback = {**query("sample", ["multiqc"]), "tool_fallback_used": 0}
        cases = (
            ("same top_k_tools", artifact("hybrid_v1", query("sample", []), cutoff=9)),
            ("same query IDs", artifact("hybrid_v1", query("different", []))),
            ("artifacts disagree", artifact("hybrid_v1", changed_text)),
            ("duplicate query id", artifact("hybrid_v1", changed_text, changed_text)),
            ("tool_fallback_used", artifact("hybrid_v1", invalid_fallback)),
            ("up to 8", artifact("hybrid_v1", query("sample", ["multiqc"] * 9))),
        )
        for message, candidate in cases:
            with self.subTest(message=message), self.assertRaisesRegex(ValueError, message):
                compare_explicit_tool_retention(baseline, candidate, labels)

    def test_rejects_invalid_labels(self):
        data = artifact("lexical_v1", query("sample", ["multiqc"]))
        label = {"id": "sample", "explicit_tools": ["multiqc"]}
        cases = (
            ("at least one query", []),
            ("supported query", [{**label, "id": "unknown"}]),
            ("text does not match", [{**label, "query": "stale annotation"}]),
            ("duplicate query id", [label, label]),
            ("unique tool IDs", [{"id": "sample", "explicit_tools": ["multiqc", "multiqc"]}]),
            ("unique tool IDs", [{"id": "sample", "negated_tools": ["multiqc"]}]),
            ("must not overlap", [{**label, "negated_tools": ["multiqc"]}]),
        )
        for message, labels in cases:
            with self.subTest(labels=labels), self.assertRaisesRegex(ValueError, message):
                compare_explicit_tool_retention(data, data, labels)
        unsupported = artifact("lexical_v1", {**data["queries"][0], "supported": False})
        with self.assertRaisesRegex(ValueError, "supported query"):
            compare_explicit_tool_retention(unsupported, unsupported, [label])

    def test_cli_exit_codes_and_machine_readable_stdout(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            base = Path(tmpdir)
            baseline = base / "baseline.json"
            candidate = base / "candidate.json"
            labels = base / "labels.json"
            baseline.write_text(
                json.dumps(artifact("lexical_v1", query("q", ["multiqc"]))), encoding="utf-8"
            )
            labels.write_text(
                json.dumps([{"id": "q", "explicit_tools": ["multiqc"]}]), encoding="utf-8"
            )
            args = ["--baseline", str(baseline), "--candidate", str(candidate), "--labels", str(labels)]
            for tools, cutoff, code, status in (
                (["multiqc"], 8, 0, "pass"),
                (["fastp"], 8, 1, "fail"),
                ([], 9, 2, None),
            ):
                candidate.write_text(
                    json.dumps(artifact("hybrid_v1", query("q", tools), cutoff=cutoff)),
                    encoding="utf-8",
                )
                stdout, stderr = StringIO(), StringIO()
                with self.subTest(status=status), redirect_stdout(stdout), redirect_stderr(stderr):
                    self.assertEqual(main(args), code)
                if status is None:
                    self.assertEqual(stdout.getvalue(), "")
                    self.assertIn("same top_k_tools", stderr.getvalue())
                else:
                    self.assertEqual(json.loads(stdout.getvalue())["status"], status)
                    self.assertEqual(stderr.getvalue(), "")

            candidate.write_text(
                json.dumps(artifact("hybrid_v1", query("q", []))), encoding="utf-8"
            )
            baseline.write_text(
                json.dumps(artifact("lexical_v1", query("q", []))), encoding="utf-8"
            )
            stdout, stderr = StringIO(), StringIO()
            with redirect_stdout(stdout), redirect_stderr(stderr):
                self.assertEqual(main(args), 2)
            self.assertEqual(json.loads(stdout.getvalue())["status"], "not_evaluated")
            self.assertEqual(stderr.getvalue(), "")


class ExplicitToolFixtureTests(unittest.TestCase):
    def test_fixtures_align_with_the_catalog_and_are_evaluable_without_embeddings(self):
        tool_catalog = load_tool_catalog()
        recipe_catalog = load_recipe_catalog(tool_catalog=tool_catalog)
        baseline = load_retrieval_queries(BASELINE_FIXTURE)
        holdout = load_retrieval_queries(HOLDOUT_FIXTURE)
        self.assertEqual(len(baseline), 64)
        self.assertEqual(len(holdout), 8)
        self.assertTrue({q.id for q in baseline}.isdisjoint(q.id for q in holdout))
        self.assertTrue({q.query for q in baseline}.isdisjoint(q.query for q in holdout))

        for queries, path, count in ((baseline, DEFAULT_LABELS, 32), (holdout, HOLDOUT_FIXTURE, 8)):
            with self.subTest(path=path):
                labels = json.loads(path.read_text(encoding="utf-8"))
                for label in labels:
                    for tool_id in label["explicit_tools"] + label.get("negated_tools", []):
                        self.assertTrue(tool_catalog.has_tool_id(tool_id), tool_id)
                data = evaluate_retrieval_queries(queries, tool_catalog, recipe_catalog)
                report = compare_explicit_tool_retention(data, data, labels)
                self.assertEqual(report["status"], "pass")
                self.assertEqual(report["labeled_query_count"], count)
                self.assertEqual(report["counts"]["dropped"], 0)


if __name__ == "__main__":
    unittest.main()
