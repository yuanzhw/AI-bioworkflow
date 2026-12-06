"""Audit explicit tool retention between two offline retrieval artifacts."""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from collections.abc import Sequence
from pathlib import Path
from typing import Any

DEFAULT_LABELS = (
    Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "retrieval_explicit_tools.json"
)
STATUS_CODES = {"pass": 0, "fail": 1, "not_evaluated": 2}


def compare_explicit_tool_retention(
    baseline: dict[str, Any],
    candidate: dict[str, Any],
    labels: list[dict[str, Any]],
) -> dict[str, Any]:
    """Compare direct tool ranks, independently of recipe-expanded context."""
    baseline_strategy, baseline_cutoff, baseline_queries = _artifact(baseline, "baseline")
    candidate_strategy, candidate_cutoff, candidate_queries = _artifact(candidate, "candidate")
    if baseline_cutoff != candidate_cutoff:
        raise ValueError("artifacts must use the same top_k_tools")
    if baseline_queries.keys() != candidate_queries.keys():
        raise ValueError("artifacts must contain the same query IDs")
    for query_id, left in baseline_queries.items():
        right = candidate_queries[query_id]
        if any(left.get(key) != right.get(key) for key in ("query", "supported", "workflow_family")):
            raise ValueError(f"{query_id}: artifacts disagree on query text, support, or family")

    labels_by_id = _by_query_id(labels, "labels")
    if not labels_by_id:
        raise ValueError("labels must contain at least one query")
    rows = []
    counts: Counter[str] = Counter()
    regression_query_count = 0
    for query_id, label in labels_by_id.items():
        left = baseline_queries.get(query_id)
        if left is None or not left["supported"]:
            raise ValueError(f"{query_id}: labels require a supported query in both artifacts")
        if "query" in label and label["query"] != left["query"]:
            raise ValueError(f"{query_id}: label query text does not match the artifacts")
        explicit = _label_tools(label.get("explicit_tools"), "explicit_tools", query_id)
        negated = _label_tools(label.get("negated_tools", []), "negated_tools", query_id)
        if set(explicit) & set(negated):
            raise ValueError(f"{query_id}: explicit_tools and negated_tools must not overlap")

        left_ranks = _direct_ranks(left)
        right_ranks = _direct_ranks(candidate_queries[query_id])
        explicit_rows = []
        for tool_id in explicit:
            row = _tool_row(tool_id, left_ranks, right_ranks)
            if row["baseline_rank"] is not None:
                outcome = "retained" if row["candidate_rank"] is not None else "dropped"
            else:
                outcome = "gained" if row["candidate_rank"] is not None else "missed_by_both"
            counts[outcome] += 1
            explicit_rows.append({**row, "outcome": outcome})
        regression_query_count += any(row["outcome"] == "dropped" for row in explicit_rows)
        rows.append(
            {
                "query_id": query_id,
                "explicit_tools": explicit_rows,
                "negated_tools": [
                    _tool_row(tool_id, left_ranks, right_ranks) for tool_id in negated
                ],
            }
        )

    baseline_hits = counts["retained"] + counts["dropped"]
    status = "fail" if counts["dropped"] else "pass" if baseline_hits else "not_evaluated"
    return {
        "schema_version": "1.0",
        "status": status,
        "baseline_strategy": baseline_strategy,
        "candidate_strategy": candidate_strategy,
        "top_k_tools": baseline_cutoff,
        "query_count": len(baseline_queries),
        "labeled_query_count": len(rows),
        "baseline_hit_count": baseline_hits,
        "regression_query_count": regression_query_count,
        "counts": {name: counts[name] for name in ("retained", "dropped", "gained", "missed_by_both")},
        "queries": rows,
    }


def _artifact(data: Any, name: str) -> tuple[str, int, dict[str, dict[str, Any]]]:
    if not isinstance(data, dict):
        raise ValueError(f"{name}: expected an evaluation artifact object")
    strategy = data.get("strategy")
    if not isinstance(strategy, str) or not strategy.strip():
        raise ValueError(f"{name}: strategy must be a non-empty string")
    cutoff = data.get("top_k_tools")
    if type(cutoff) is not int or cutoff < 1:
        raise ValueError(f"{name}: top_k_tools must be a positive integer")
    queries = _by_query_id(data.get("queries"), name)
    for query_id, query in queries.items():
        if not isinstance(query.get("query"), str) or not isinstance(query.get("supported"), bool):
            raise ValueError(f"{name} {query_id}: invalid query text or support label")
        if not isinstance(query.get("tool_fallback_used"), bool):
            raise ValueError(f"{name} {query_id}: tool_fallback_used must be a boolean")
        tools = query.get("retrieved_tools")
        if not _is_string_list(tools) or len(tools) > cutoff:
            raise ValueError(f"{name} {query_id}: expected up to {cutoff} retrieved tool IDs")
    return strategy, cutoff, queries


def _by_query_id(data: Any, name: str) -> dict[str, dict[str, Any]]:
    if not isinstance(data, list):
        raise ValueError(f"{name}: expected an array of query records")
    indexed = {}
    for row in data:
        query_id = row.get("id") if isinstance(row, dict) else None
        if not isinstance(query_id, str) or not query_id.strip():
            raise ValueError(f"{name}: query records require a non-empty id")
        if query_id in indexed:
            raise ValueError(f"{name}: duplicate query id {query_id}")
        indexed[query_id] = row
    return indexed


def _is_string_list(value: Any) -> bool:
    return isinstance(value, list) and all(isinstance(item, str) and item.strip() for item in value)


def _label_tools(tools: Any, key: str, query_id: str) -> list[str]:
    if not _is_string_list(tools) or len(set(tools)) != len(tools):
        raise ValueError(f"{query_id}: {key} must contain unique tool IDs")
    return tools


def _direct_ranks(query: dict[str, Any]) -> dict[str, int]:
    ranks: dict[str, int] = {}
    if not query["tool_fallback_used"]:
        for rank, tool_id in enumerate(query["retrieved_tools"], start=1):
            ranks.setdefault(tool_id, rank)
    return ranks


def _tool_row(
    tool_id: str, baseline_ranks: dict[str, int], candidate_ranks: dict[str, int]
) -> dict[str, Any]:
    return {
        "tool_id": tool_id,
        "baseline_rank": baseline_ranks.get(tool_id),
        "candidate_rank": candidate_ranks.get(tool_id),
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", required=True, type=Path, help="Baseline evaluation JSON")
    parser.add_argument("--candidate", required=True, type=Path, help="Candidate evaluation JSON")
    parser.add_argument("--labels", default=DEFAULT_LABELS, type=Path, help="Explicit tool labels")
    args = parser.parse_args(argv)

    try:
        inputs = [
            json.loads(path.read_text(encoding="utf-8"))
            for path in (args.baseline, args.candidate, args.labels)
        ]
        result = compare_explicit_tool_retention(*inputs)
    except (OSError, ValueError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    print(json.dumps(result, indent=2))
    return STATUS_CODES[result["status"]]


if __name__ == "__main__":
    sys.exit(main())
