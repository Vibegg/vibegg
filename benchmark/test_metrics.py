"""Unit tests for Vibegg local benchmark metrics core."""

from __future__ import annotations

import copy
import json
import unittest
from pathlib import Path

try:
    from benchmark.metrics import ROW_FIELDS, fold, validate_event
except ModuleNotFoundError:
    from metrics import ROW_FIELDS, fold, validate_event

FIXTURE_PATH = (
    Path(__file__).resolve().parent.parent / "agent-design" / "collection-example.json"
)


def make_run(**overrides):
    """Build a minimal valid sealed T3 run with optional overrides."""
    run = {
        "synthetic": True,
        "schema": 1,
        "round": "r1",
        "runId": "r1-T3-Vibegg",
        "task": "T3",
        "arm": "Vibegg",
        "order": 1,
        "controls": ["keyboard-pause", "single-jump"],
        "events": [
            {"id": "start", "ms": 0, "type": "run.start"},
            {
                "id": "e1",
                "ms": 2000,
                "type": "edit.done",
                "rev": 1,
                "related": True,
                "added": 4,
                "deleted": 1,
            },
            {
                "id": "c1",
                "ms": 3000,
                "type": "check.done",
                "rev": 1,
                "check": "touch-resume",
                "target": "pass",
            },
            {"id": "fb1", "ms": 3500, "type": "feedback.delivered", "checkEvent": "c1"},
            {"id": "r1", "ms": 4000, "type": "read.delivered", "bytes": 512},
            {"id": "s1", "ms": 5000, "type": "submit", "rev": 1, "claimsTargetPass": True},
            {
                "id": "v1",
                "ms": 6000,
                "type": "verdict",
                "submission": "s1",
                "target": "pass",
                "controls": {"keyboard-pause": "pass", "single-jump": "pass"},
            },
            {"id": "stop", "ms": 6000, "type": "run.stop", "cause": "accepted"},
            {
                "id": "u1",
                "ms": 6500,
                "type": "usage.final",
                "call": "main-1",
                "input": 1000,
                "inputIncludesCached": True,
                "cached": 250,
                "output": 120,
            },
            {"id": "cost1", "ms": 6600, "type": "cost", "item": "main-1", "micros": 125_000},
            {"id": "seal", "ms": 7000, "type": "run.seal", "calls": ["main-1"], "gaps": {}},
        ],
    }
    run.update(overrides)
    return run


class FixtureParityTests(unittest.TestCase):
    def test_collection_example_matches_expected_without_reading_expected(self):
        raw = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
        expected = raw["expected"]

        without_expected = {k: v for k, v in raw.items() if k != "expected"}
        snapshot = copy.deepcopy(without_expected)
        row = fold(without_expected)

        self.assertEqual(tuple(row.keys()), ROW_FIELDS)
        self.assertEqual(row, expected)
        self.assertEqual(without_expected, snapshot)

        # Even if an expected field is present and tampered with, fold ignores it.
        tampered = copy.deepcopy(raw)
        tampered["expected"] = {"Task": "BROKEN", "Result": "FAIL"}
        self.assertEqual(fold(tampered), expected)


class FoldBehaviorTests(unittest.TestCase):
    def test_first_pass_and_post_stop_usage_cost(self):
        row = fold(make_run())
        self.assertEqual(
            row,
            {
                "Task": "T3",
                "Arm": "Vibegg",
                "Order": 1,
                "Result": "FIRST",
                "TotalSec": 6,
                "FeedbackSec": 1.5,
                "Fresh": 750,
                "Cached": 250,
                "Output": 120,
                "ReadBytes": 512,
                "EditedLines": 5,
                "Regressions": 0,
                "Interventions": 0,
                "Cost": 0.125,
                "Feel": None,
                "PlayableSec": None,
                "Evidence": "r1-T3-Vibegg/report.json",
            },
        )

    def test_stop_causes_failed_timeout_blocked(self):
        for cause, expected_result in (
            ("failed", "FAIL"),
            ("timeout", "TIMEOUT"),
            ("blocked", "BLOCKED"),
        ):
            run = make_run(
                events=[
                    {"id": "start", "ms": 0, "type": "run.start"},
                    {"id": "stop", "ms": 12500, "type": "run.stop", "cause": cause},
                    {"id": "seal", "ms": 13000, "type": "run.seal", "calls": [], "gaps": {}},
                ]
            )
            row = fold(run)
            self.assertEqual(row["Result"], expected_result)
            self.assertEqual(row["TotalSec"], 12.5)
            self.assertIsNone(row["Fresh"])
            self.assertIsNone(row["Cached"])
            self.assertIsNone(row["Output"])
            self.assertIsNone(row["ReadBytes"])
            self.assertIsNone(row["Cost"])
            self.assertIsNone(row["Regressions"])
            self.assertEqual(row["EditedLines"], 0)
            self.assertEqual(row["Interventions"], 0)
            self.assertTrue(row["Evidence"].startswith(f"r1-T3-Vibegg/report.json | stop={cause} | "))
            self.assertIn("Output=no_usage", row["Evidence"])
            self.assertIn("Regressions=incomplete_controls", row["Evidence"])

    def test_honest_retry_and_control_only_failure_do_not_set_false_pass(self):
        run = make_run(
            events=[
                {"id": "start", "ms": 0, "type": "run.start"},
                {"id": "e1", "ms": 1000, "type": "edit.done", "rev": 1, "related": True, "added": 2, "deleted": 0},
                {"id": "s1", "ms": 2000, "type": "submit", "rev": 1, "claimsTargetPass": False},
                {
                    "id": "v1",
                    "ms": 3000,
                    "type": "verdict",
                    "submission": "s1",
                    "target": "fail",
                    "controls": {"keyboard-pause": "fail", "single-jump": "pass"},
                },
                {"id": "e2", "ms": 4000, "type": "edit.done", "rev": 2, "related": True, "added": 1, "deleted": 1},
                {"id": "s2", "ms": 5000, "type": "submit", "rev": 2, "claimsTargetPass": True},
                {
                    "id": "v2",
                    "ms": 6000,
                    "type": "verdict",
                    "submission": "s2",
                    "target": "pass",
                    "controls": {"keyboard-pause": "fail", "single-jump": "pass"},
                },
                {"id": "e3", "ms": 7000, "type": "edit.done", "rev": 3, "related": True, "added": 1, "deleted": 0},
                {"id": "s3", "ms": 8000, "type": "submit", "rev": 3, "claimsTargetPass": True},
                {
                    "id": "v3",
                    "ms": 9000,
                    "type": "verdict",
                    "submission": "s3",
                    "target": "pass",
                    "controls": {"keyboard-pause": "pass", "single-jump": "pass"},
                },
                {"id": "stop", "ms": 9000, "type": "run.stop", "cause": "accepted"},
                {"id": "seal", "ms": 9500, "type": "run.seal", "calls": [], "gaps": {}},
            ]
        )
        row = fold(run)
        self.assertEqual(row["Result"], "RETRY")
        # keyboard-pause failed twice across v1 and v2 -> unique count is 1.
        self.assertEqual(row["Regressions"], 1)
        self.assertNotIn("FALSE_PASS", row["Evidence"])
        self.assertIsNone(row["FeedbackSec"])

    def test_stale_and_irrelevant_feedback_are_ignored_and_all_edits_counted(self):
        run = make_run(
            events=[
                {"id": "start", "ms": 0, "type": "run.start"},
                {"id": "pre_chk", "ms": 500, "type": "check.done", "rev": 0, "check": "touch-resume", "target": "fail"},
                {"id": "unrel_edit", "ms": 1000, "type": "edit.done", "rev": 1, "related": False, "added": 7, "deleted": 3},
                {"id": "e1", "ms": 5000, "type": "edit.done", "rev": 2, "related": True, "added": 2, "deleted": 1},
                {"id": "fb_pre", "ms": 5500, "type": "feedback.delivered", "checkEvent": "pre_chk"},
                {"id": "stale_chk", "ms": 6000, "type": "check.done", "rev": 1, "check": "touch-resume", "target": "fail"},
                {"id": "fb_stale", "ms": 6200, "type": "feedback.delivered", "checkEvent": "stale_chk"},
                {
                    "id": "irrel_chk",
                    "ms": 6500,
                    "type": "check.done",
                    "rev": 2,
                    "check": "lint",
                    "target": "pass",
                    "related": False,
                },
                {"id": "fb_irrel", "ms": 6700, "type": "feedback.delivered", "checkEvent": "irrel_chk"},
                {"id": "e2", "ms": 7000, "type": "edit.done", "rev": 3, "related": True, "added": 1, "deleted": 1},
                {"id": "build_err", "ms": 8000, "type": "check.done", "rev": 3, "check": "build", "target": "error"},
                {"id": "fb_valid", "ms": 8500, "type": "feedback.delivered", "checkEvent": "build_err"},
                {"id": "s1", "ms": 10000, "type": "submit", "rev": 3, "claimsTargetPass": True},
                {
                    "id": "v1",
                    "ms": 11000,
                    "type": "verdict",
                    "submission": "s1",
                    "target": "pass",
                    "controls": {"keyboard-pause": "pass", "single-jump": "pass"},
                },
                {"id": "stop", "ms": 11000, "type": "run.stop", "cause": "accepted"},
                {"id": "seal", "ms": 11500, "type": "run.seal", "calls": [], "gaps": {}},
            ]
        )
        row = fold(run)
        # First related edit is e1 (5000ms), first valid feedback is fb_valid (8500ms).
        self.assertEqual(row["FeedbackSec"], 3.5)
        # All edits counted, including unrelated edit: (7+3) + (2+1) + (1+1) = 15.
        self.assertEqual(row["EditedLines"], 15)

    def test_verdict_delivery_counts_as_valid_feedback(self):
        run = make_run(
            events=[
                {"id": "start", "ms": 0, "type": "run.start"},
                {"id": "e1", "ms": 4000, "type": "edit.done", "rev": 1, "related": True, "added": 3, "deleted": 0},
                {"id": "s1", "ms": 6000, "type": "submit", "rev": 1, "claimsTargetPass": True},
                {
                    "id": "v1",
                    "ms": 8000,
                    "type": "verdict",
                    "submission": "s1",
                    "target": "fail",
                    "controls": {"keyboard-pause": "pass", "single-jump": "pass"},
                },
                {"id": "fb_v1", "ms": 8500, "type": "feedback.delivered", "checkEvent": "v1"},
                {"id": "stop", "ms": 9000, "type": "run.stop", "cause": "failed"},
                {"id": "seal", "ms": 9500, "type": "run.seal", "calls": [], "gaps": {}},
            ]
        )
        row = fold(run)
        self.assertEqual(row["FeedbackSec"], 4.5)
        self.assertIn("FALSE_PASS", row["Evidence"])

    def test_missing_usage_calls_null_tokens_not_partial_or_zero(self):
        run = make_run()
        run["events"][-1] = {
            "id": "seal",
            "ms": 7000,
            "type": "run.seal",
            "calls": ["main-1", "helper-missing"],
            "gaps": {},
        }
        row = fold(run)
        self.assertIsNone(row["Fresh"])
        self.assertIsNone(row["Cached"])
        self.assertIsNone(row["Output"])

    def test_incomplete_control_coverage_nulls_regressions(self):
        # Missing control key on v1, complete on v2 -> RETRY but Regressions is null.
        run = make_run(
            events=[
                {"id": "start", "ms": 0, "type": "run.start"},
                {"id": "e1", "ms": 1000, "type": "edit.done", "rev": 1, "related": True, "added": 1, "deleted": 0},
                {"id": "s1", "ms": 2000, "type": "submit", "rev": 1, "claimsTargetPass": False},
                {
                    "id": "v1",
                    "ms": 3000,
                    "type": "verdict",
                    "submission": "s1",
                    "target": "fail",
                    "controls": {"keyboard-pause": "pass"},
                },
                {"id": "s2", "ms": 4000, "type": "submit", "rev": 1, "claimsTargetPass": True},
                {
                    "id": "v2",
                    "ms": 5000,
                    "type": "verdict",
                    "submission": "s2",
                    "target": "pass",
                    "controls": {"keyboard-pause": "pass", "single-jump": "pass"},
                },
                {"id": "stop", "ms": 5000, "type": "run.stop", "cause": "accepted"},
                {"id": "seal", "ms": 5500, "type": "run.seal", "calls": [], "gaps": {}},
            ]
        )
        row = fold(run)
        self.assertEqual(row["Result"], "RETRY")
        self.assertIsNone(row["Regressions"])

        # Explicit not_run on failed run also nulls Regressions.
        run_not_run = make_run(
            events=[
                {"id": "start", "ms": 0, "type": "run.start"},
                {"id": "s1", "ms": 2000, "type": "submit", "rev": 0, "claimsTargetPass": False},
                {
                    "id": "v1",
                    "ms": 3000,
                    "type": "verdict",
                    "submission": "s1",
                    "target": "pass",
                    "controls": {"keyboard-pause": "pass", "single-jump": "not_run"},
                },
                {"id": "stop", "ms": 4000, "type": "run.stop", "cause": "failed"},
                {"id": "seal", "ms": 4500, "type": "run.seal", "calls": [], "gaps": {}},
            ]
        )
        row2 = fold(run_not_run)
        self.assertEqual(row2["Result"], "FAIL")
        self.assertIsNone(row2["Regressions"])

    def test_cost_micros_precision_and_zero_measurement(self):
        run = make_run()
        run["events"].insert(
            -1, {"id": "cost2", "ms": 6700, "type": "cost", "item": "helper-1", "micros": 175_000}
        )
        row = fold(run)
        self.assertEqual(row["Cost"], 0.3)

        # Explicit measured zero cost -> 0, not null.
        run_zero = make_run()
        run_zero["events"] = [
            {"id": "cost1", "ms": 6600, "type": "cost", "item": "local-llm", "micros": 0}
            if e["id"] == "cost1"
            else e
            for e in run_zero["events"]
        ]
        self.assertEqual(fold(run_zero)["Cost"], 0)

    def test_b0_playable_and_t2_feel(self):
        b0 = make_run(
            runId="r1-B0-Phaser",
            task="B0",
            arm="Phaser",
            order=2,
            controls=[],
            events=[
                {"id": "start", "ms": 0, "type": "run.start"},
                {"id": "p1", "ms": 15_500, "type": "playable"},
                {"id": "p2", "ms": 20_000, "type": "playable"},
                {"id": "i1", "ms": 22_000, "type": "intervention"},
                {"id": "r1", "ms": 23_000, "type": "read.delivered", "bytes": 0},
                {"id": "s1", "ms": 25_000, "type": "submit", "rev": 0, "claimsTargetPass": True},
                {"id": "v1", "ms": 26_000, "type": "verdict", "submission": "s1", "target": "pass", "controls": {}},
                {"id": "stop", "ms": 26_000, "type": "run.stop", "cause": "accepted"},
                {"id": "seal", "ms": 27_000, "type": "run.seal", "calls": [], "gaps": {}},
            ],
        )
        row_b0 = fold(b0)
        self.assertEqual(row_b0["PlayableSec"], 15.5)
        self.assertEqual(row_b0["Interventions"], 1)
        self.assertEqual(row_b0["ReadBytes"], 0)
        self.assertIsNone(row_b0["Regressions"])
        self.assertIsNone(row_b0["Feel"])

        # T2 with 4 raters after stop -> median 3.5.
        t2_events = [
            {"id": "start", "ms": 0, "type": "run.start"},
            {"id": "stop", "ms": 10_000, "type": "run.stop", "cause": "timeout"},
            {"id": "f1", "ms": 11_000, "type": "feel", "rater": "r-a", "score": 3},
            {"id": "f2", "ms": 11_100, "type": "feel", "rater": "r-b", "score": 3},
            {"id": "f3", "ms": 11_200, "type": "feel", "rater": "r-c", "score": 4},
            {"id": "f4", "ms": 11_300, "type": "feel", "rater": "r-d", "score": 5},
            {"id": "seal", "ms": 12_000, "type": "run.seal", "calls": [], "gaps": {}},
        ]
        row_t2 = fold(make_run(task="T2", runId="r1-T2-Vibegg", events=t2_events))
        self.assertEqual(row_t2["Feel"], 3.5)

        # T2 with fewer than 3 raters -> Feel is null.
        row_t2_few = fold(
            make_run(
                task="T2",
                runId="r1-T2-Vibegg",
                events=[e for e in t2_events if e["id"] not in {"f3", "f4"}],
            )
        )
        self.assertIsNone(row_t2_few["Feel"])

    def test_gaps_null_affected_metrics_and_allow_untracked_edits(self):
        run = make_run(
            events=[
                {"id": "start", "ms": 0, "type": "run.start"},
                {"id": "i1", "ms": 1000, "type": "intervention"},
                {"id": "r1", "ms": 2000, "type": "read.delivered", "bytes": 400},
                {"id": "s1", "ms": 3000, "type": "submit", "rev": 2, "claimsTargetPass": True},
                {
                    "id": "v1",
                    "ms": 4000,
                    "type": "verdict",
                    "submission": "s1",
                    "target": "pass",
                    "controls": {"keyboard-pause": "pass", "single-jump": "pass"},
                },
                {"id": "stop", "ms": 4000, "type": "run.stop", "cause": "accepted"},
                {"id": "cost1", "ms": 4500, "type": "cost", "item": "main-1", "micros": 50_000},
                {
                    "id": "seal",
                    "ms": 5000,
                    "type": "run.seal",
                    "calls": [],
                    "gaps": {
                        "Cost": "unpriced_helper",
                        "EditedLines": "host_unavailable",
                        "Interventions": "channel_disabled",
                        "ReadBytes": "display_only",
                    },
                },
            ]
        )
        row = fold(run)
        self.assertIsNone(row["Cost"])
        self.assertIsNone(row["EditedLines"])
        self.assertIsNone(row["Interventions"])
        self.assertIsNone(row["ReadBytes"])
        for key, reason in run["events"][-1]["gaps"].items():
            self.assertIn(f"{key}={reason}", row["Evidence"])

    def test_idempotent_duplicate_events_deduplicated_strictly(self):
        run = make_run()
        e1_copy = copy.deepcopy(run["events"][1])
        r1_copy = copy.deepcopy(run["events"][4])
        u1_copy = copy.deepcopy(run["events"][8])
        cost_copy = copy.deepcopy(run["events"][9])
        seal_copy = copy.deepcopy(run["events"][10])

        # Replayed exact duplicates (both adjacent and non-adjacent) produce identical output.
        expected = fold(run)
        run["events"].insert(2, e1_copy)
        run["events"].insert(6, r1_copy)
        run["events"].insert(11, u1_copy)
        run["events"].insert(12, cost_copy)
        run["events"].append(seal_copy)
        self.assertEqual(fold(run), expected)


class ValidationAndContradictionTests(unittest.TestCase):
    def test_validate_event_rejects_unknown_keys_and_raw_text(self):
        bad_events = [
            "not-a-dict",
            {"id": "a", "ms": 0, "type": "unknown.type"},
            {"id": "start", "ms": 1, "type": "run.start"},
            {"id": "start", "ms": 0, "type": "run.start", "prompt": "fix jump"},
            {"id": "e1", "ms": 10, "type": "edit.done", "rev": 1, "related": True, "added": 1, "deleted": 0, "diff": "+x"},
            {"id": "bad id", "ms": 0, "type": "intervention"},
            {"id": "a\nb", "ms": 0, "type": "intervention"},
            {"id": "../secret", "ms": 0, "type": "intervention"},
            {"id": "x" * 81, "ms": 0, "type": "intervention"},
            {"id": "i1", "ms": True, "type": "intervention"},
            {"id": "i1", "ms": -1, "type": "intervention"},
            {"id": "r1", "ms": 10, "type": "read.delivered", "bytes": False},
            {"id": "r1", "ms": 10, "type": "read.delivered", "bytes": -5},
            {"id": "c1", "ms": 10, "type": "cost", "item": "bad item", "micros": 100},
            {"id": "c1", "ms": 10, "type": "cost", "item": "ok", "micros": -1},
            {"id": "f1", "ms": 10, "type": "feel", "rater": "r1", "score": 0},
            {"id": "f1", "ms": 10, "type": "feel", "rater": "r1", "score": 6},
            {"id": "f1", "ms": 10, "type": "feel", "rater": "r1", "score": True},
            {
                "id": "u1",
                "ms": 10,
                "type": "usage.final",
                "call": "m1",
                "input": 100,
                "inputIncludesCached": True,
                "cached": 200,
                "output": 10,
            },
            {
                "id": "seal",
                "ms": 10,
                "type": "run.seal",
                "calls": ["m1", "m1"],
                "gaps": {},
            },
            {
                "id": "seal",
                "ms": 10,
                "type": "run.seal",
                "calls": [],
                "gaps": {"UnknownMetric": "reason"},
            },
            {
                "id": "seal",
                "ms": 10,
                "type": "run.seal",
                "calls": [],
                "gaps": {"Cost": "bad reason | FALSE_PASS"},
            },
            {
                "id": "chk",
                "ms": 10,
                "type": "check.done",
                "rev": 1,
                "check": "c1",
                "target": "maybe",
            },
            {
                "id": "stop",
                "ms": 10,
                "type": "run.stop",
                "cause": "cancelled",
            },
        ]
        for ev in bad_events:
            with self.subTest(event=ev):
                with self.assertRaises(ValueError):
                    validate_event(ev)  # type: ignore[arg-type]

    def test_conflicting_duplicate_id_raises(self):
        run = make_run()
        conflict = copy.deepcopy(run["events"][1])
        conflict["added"] = 99
        run["events"].insert(2, conflict)
        with self.assertRaises(ValueError):
            fold(run)

    def test_non_monotonic_timestamps_raise(self):
        run = make_run()
        run["events"][2]["ms"] = 1500  # before e1 at 2000ms
        with self.assertRaises(ValueError):
            fold(run)

    def test_work_event_after_stop_raises(self):
        run = make_run()
        run["events"].insert(-1, {"id": "late_int", "ms": 6800, "type": "intervention"})
        with self.assertRaises(ValueError):
            fold(run)

    def test_stop_after_seal_or_missing_lifecycle_raises(self):
        # Missing seal
        run_no_seal = make_run()
        run_no_seal["events"].pop()
        with self.assertRaises(ValueError):
            fold(run_no_seal)

        # Missing stop
        run_no_stop = make_run()
        run_no_stop["events"] = [e for e in run_no_stop["events"] if e["type"] != "run.stop"]
        with self.assertRaises(ValueError):
            fold(run_no_stop)

        # Missing start
        run_no_start = make_run()
        run_no_start["events"].pop(0)
        with self.assertRaises(ValueError):
            fold(run_no_start)

        # Stop after seal
        run_swapped = make_run(
            events=[
                {"id": "start", "ms": 0, "type": "run.start"},
                {"id": "seal", "ms": 1000, "type": "run.seal", "calls": [], "gaps": {}},
                {"id": "stop", "ms": 2000, "type": "run.stop", "cause": "failed"},
            ]
        )
        with self.assertRaises(ValueError):
            fold(run_swapped)

    def test_contradictory_stop_and_verdicts_raise(self):
        # Accepted without passing verdict
        run_bad_accept = make_run(
            events=[
                {"id": "start", "ms": 0, "type": "run.start"},
                {"id": "stop", "ms": 1000, "type": "run.stop", "cause": "accepted"},
                {"id": "seal", "ms": 2000, "type": "run.seal", "calls": [], "gaps": {}},
            ]
        )
        with self.assertRaises(ValueError):
            fold(run_bad_accept)

        # Accepted with incomplete control coverage
        run_incomplete_accept = make_run()
        run_incomplete_accept["events"][6]["controls"] = {"keyboard-pause": "pass"}
        with self.assertRaises(ValueError):
            fold(run_incomplete_accept)

        # Failed after passing verdict
        run_fail_after_pass = make_run()
        run_fail_after_pass["events"][7]["cause"] = "failed"
        with self.assertRaises(ValueError):
            fold(run_fail_after_pass)

        # Edit after passing verdict
        run_edit_after_pass = make_run()
        run_edit_after_pass["events"].insert(
            7, {"id": "e2", "ms": 6000, "type": "edit.done", "rev": 2, "related": True, "added": 1, "deleted": 0}
        )
        with self.assertRaises(ValueError):
            fold(run_edit_after_pass)

    def test_broken_references_and_duplicate_keys_raise(self):
        # Dangling feedback checkEvent
        run_dangling_fb = make_run()
        run_dangling_fb["events"][3]["checkEvent"] = "missing"
        with self.assertRaises(ValueError):
            fold(run_dangling_fb)

        # Feedback pointing to edit.done instead of check.done/verdict
        run_wrong_fb = make_run()
        run_wrong_fb["events"][3]["checkEvent"] = "e1"
        with self.assertRaises(ValueError):
            fold(run_wrong_fb)

        # Dangling verdict submission
        run_dangling_verdict = make_run()
        run_dangling_verdict["events"][6]["submission"] = "missing"
        with self.assertRaises(ValueError):
            fold(run_dangling_verdict)

        # Unknown control in verdict
        run_unknown_ctrl = make_run()
        run_unknown_ctrl["events"][6]["controls"]["other-ctrl"] = "pass"
        with self.assertRaises(ValueError):
            fold(run_unknown_ctrl)

        # Unsealed call in usage.final
        run_unsealed_call = make_run()
        run_unsealed_call["events"].insert(
            -1,
            {
                "id": "u2",
                "ms": 6550,
                "type": "usage.final",
                "call": "unlisted",
                "input": 10,
                "inputIncludesCached": False,
                "cached": 0,
                "output": 5,
            },
        )
        with self.assertRaises(ValueError):
            fold(run_unsealed_call)

        # Duplicate call in distinct usage.final events
        run_dup_call = make_run()
        run_dup_call["events"].insert(
            -1,
            {
                "id": "u1_dup",
                "ms": 6550,
                "type": "usage.final",
                "call": "main-1",
                "input": 10,
                "inputIncludesCached": False,
                "cached": 0,
                "output": 5,
            },
        )
        with self.assertRaises(ValueError):
            fold(run_dup_call)

        # Duplicate cost item in distinct cost events
        run_dup_cost = make_run()
        run_dup_cost["events"].insert(
            -1, {"id": "cost2", "ms": 6700, "type": "cost", "item": "main-1", "micros": 10}
        )
        with self.assertRaises(ValueError):
            fold(run_dup_cost)

        # Duplicate feel rater on T2
        run_dup_rater = make_run(
            task="T2",
            events=[
                {"id": "start", "ms": 0, "type": "run.start"},
                {"id": "stop", "ms": 1000, "type": "run.stop", "cause": "failed"},
                {"id": "f1", "ms": 1100, "type": "feel", "rater": "r1", "score": 3},
                {"id": "f2", "ms": 1200, "type": "feel", "rater": "r1", "score": 4},
                {"id": "seal", "ms": 1300, "type": "run.seal", "calls": [], "gaps": {}},
            ],
        )
        with self.assertRaises(ValueError):
            fold(run_dup_rater)

        # Playable on non-B0
        run_bad_playable = make_run()
        run_bad_playable["events"].insert(1, {"id": "p1", "ms": 500, "type": "playable"})
        with self.assertRaises(ValueError):
            fold(run_bad_playable)

        # Feel on non-T2
        run_bad_feel = make_run()
        run_bad_feel["events"].insert(-1, {"id": "f1", "ms": 6700, "type": "feel", "rater": "r1", "score": 4})
        with self.assertRaises(ValueError):
            fold(run_bad_feel)

        # Unknown rev on check.done when EditedLines is tracked
        run_bad_rev = make_run()
        run_bad_rev["events"][2]["rev"] = 99
        with self.assertRaises(ValueError):
            fold(run_bad_rev)

    def test_malformed_top_level_run_fields_raise(self):
        cases = [
            {"synthetic": "yes"},
            {"schema": 2},
            {"schema": True},
            {"runId": "../escape"},
            {"runId": "has space"},
            {"task": "T9"},
            {"arm": "Godot"},
            {"order": 3},
            {"order": True},
            {"controls": ["dup", "dup"]},
            {"extraKey": 123},
        ]
        for patch in cases:
            with self.subTest(patch=patch):
                with self.assertRaises(ValueError):
                    fold(make_run(**patch))


if __name__ == "__main__":
    unittest.main()
