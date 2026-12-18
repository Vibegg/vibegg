"""Core event validator and run-to-row folder for Vibegg local benchmarks."""

from __future__ import annotations

import re
from statistics import median
from typing import Any

SCHEMA_VERSION = 1

TASKS = frozenset({"B0", "T1", "T2", "T3", "T4", "T5", "T6"})
ARMS = frozenset({"Phaser", "Vibegg"})
ORDERS = frozenset({1, 2})

STOP_CAUSES = frozenset({"accepted", "failed", "timeout", "blocked"})
CHECK_TARGETS = frozenset({"pass", "fail", "error"})
VERDICT_TARGETS = frozenset({"pass", "fail"})
CONTROL_STATUSES = frozenset({"pass", "fail", "not_run", "skipped"})
POST_STOP_TYPES = frozenset({"usage.final", "cost", "feel"})

ROW_FIELDS = (
    "Task",
    "Arm",
    "Order",
    "Result",
    "TotalSec",
    "FeedbackSec",
    "Fresh",
    "Cached",
    "Output",
    "ReadBytes",
    "EditedLines",
    "Regressions",
    "Interventions",
    "Cost",
    "Feel",
    "PlayableSec",
    "Evidence",
)

GAP_METRIC_ORDER = ROW_FIELDS[4:-1]
GAP_METRICS = frozenset(GAP_METRIC_ORDER)
HEADER = frozenset({"synthetic", "schema", "round", "runId", "task", "arm", "order", "controls"})

_COMMON_EVENT_KEYS = frozenset({"id", "ms", "type"})
_EVENT_SCHEMAS: dict[str, tuple[frozenset[str], frozenset[str]]] = {
    "run.start": (_COMMON_EVENT_KEYS, frozenset()),
    "usage.final": (
        _COMMON_EVENT_KEYS | {"call", "input", "inputIncludesCached", "cached", "output"},
        frozenset(),
    ),
    "edit.done": (
        _COMMON_EVENT_KEYS | {"rev", "related", "added", "deleted"},
        frozenset(),
    ),
    "check.done": (
        _COMMON_EVENT_KEYS | {"rev", "check", "target"},
        frozenset({"related"}),
    ),
    "feedback.delivered": (_COMMON_EVENT_KEYS | {"checkEvent"}, frozenset()),
    "submit": (_COMMON_EVENT_KEYS | {"rev", "claimsTargetPass"}, frozenset()),
    "verdict": (_COMMON_EVENT_KEYS | {"submission", "target", "controls"}, frozenset()),
    "run.stop": (_COMMON_EVENT_KEYS | {"cause"}, frozenset()),
    "run.seal": (_COMMON_EVENT_KEYS | {"calls", "gaps"}, frozenset()),
    "read.delivered": (_COMMON_EVENT_KEYS | {"bytes"}, frozenset()),
    "intervention": (_COMMON_EVENT_KEYS, frozenset()),
    "playable": (_COMMON_EVENT_KEYS, frozenset()),
    "cost": (_COMMON_EVENT_KEYS | {"item", "micros"}, frozenset()),
    "feel": (_COMMON_EVENT_KEYS | {"rater", "score"}, frozenset()),
}

_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$")
_SAFE_TOKEN_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$")


def _is_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _require_int(
    value: Any,
    name: str,
    *,
    min_value: int = 0,
    max_value: int | None = None,
) -> int:
    if not _is_int(value):
        raise ValueError(f"{name} must be an integer")
    if value < min_value:
        raise ValueError(f"{name} must be >= {min_value}")
    if max_value is not None and value > max_value:
        raise ValueError(f"{name} must be <= {max_value}")
    return value


def _require_bool(value: Any, name: str) -> bool:
    if not isinstance(value, bool):
        raise ValueError(f"{name} must be a bool")
    return value


def _require_id(value: Any, name: str, *, path_safe: bool = False) -> str:
    if not isinstance(value, str):
        raise ValueError(f"{name} must be a string")
    pattern = _SAFE_TOKEN_RE if path_safe else _ID_RE
    if not pattern.fullmatch(value) or ".." in value:
        raise ValueError(f"{name} must be a short sanitized identifier")
    return value


def _require_keys(
    mapping: Any,
    required: frozenset[str],
    optional: frozenset[str],
    label: str,
) -> dict[str, Any]:
    if not isinstance(mapping, dict):
        raise ValueError(f"{label} must be a dict")
    keys = set(mapping.keys())
    missing = required - keys
    if missing:
        raise ValueError(f"{label} missing required keys: {sorted(missing)}")
    unknown = keys - (required | optional)
    if unknown:
        raise ValueError(f"{label} has unknown keys: {sorted(unknown)}")
    return mapping


def _ms_to_sec(ms: int) -> int | float:
    return ms // 1000 if ms % 1000 == 0 else ms / 1000


def _micros_to_unit(micros: int) -> int | float:
    return micros // 1_000_000 if micros % 1_000_000 == 0 else micros / 1_000_000


def validate_event(event: dict[str, Any]) -> None:
    """Validate a single event before saving or folding; raise ValueError on invalid input."""
    if not isinstance(event, dict):
        raise ValueError("event must be a dict")

    event_type = event.get("type")
    if not isinstance(event_type, str) or event_type not in _EVENT_SCHEMAS:
        raise ValueError(f"unknown or invalid event type: {event_type!r}")

    required, optional = _EVENT_SCHEMAS[event_type]
    _require_keys(event, required, optional, f"event({event_type})")

    _require_id(event["id"], "event.id")
    ms = _require_int(event["ms"], "event.ms", min_value=0)

    if event_type == "run.start":
        if ms != 0:
            raise ValueError("run.start ms must be 0")
    elif event_type == "usage.final":
        _require_id(event["call"], "usage.final.call")
        inp = _require_int(event["input"], "usage.final.input", min_value=0)
        includes_cached = _require_bool(
            event["inputIncludesCached"], "usage.final.inputIncludesCached"
        )
        cached = _require_int(event["cached"], "usage.final.cached", min_value=0)
        _require_int(event["output"], "usage.final.output", min_value=0)
        if includes_cached and inp < cached:
            raise ValueError("usage.final input cannot be less than cached")
    elif event_type == "edit.done":
        _require_int(event["rev"], "edit.done.rev", min_value=1)
        _require_bool(event["related"], "edit.done.related")
        _require_int(event["added"], "edit.done.added", min_value=0)
        _require_int(event["deleted"], "edit.done.deleted", min_value=0)
    elif event_type == "check.done":
        _require_int(event["rev"], "check.done.rev", min_value=0)
        _require_id(event["check"], "check.done.check")
        target = event["target"]
        if not isinstance(target, str) or target not in CHECK_TARGETS:
            raise ValueError(f"check.done.target must be one of {sorted(CHECK_TARGETS)}")
        if "related" in event:
            _require_bool(event["related"], "check.done.related")
    elif event_type == "feedback.delivered":
        _require_id(event["checkEvent"], "feedback.delivered.checkEvent")
    elif event_type == "submit":
        _require_int(event["rev"], "submit.rev", min_value=0)
        _require_bool(event["claimsTargetPass"], "submit.claimsTargetPass")
    elif event_type == "verdict":
        _require_id(event["submission"], "verdict.submission")
        target = event["target"]
        if not isinstance(target, str) or target not in VERDICT_TARGETS:
            raise ValueError(f"verdict.target must be one of {sorted(VERDICT_TARGETS)}")
        controls = event["controls"]
        if not isinstance(controls, dict):
            raise ValueError("verdict.controls must be a dict")
        for control_id, status in controls.items():
            _require_id(control_id, "verdict.controls key")
            if not isinstance(status, str) or status not in CONTROL_STATUSES:
                raise ValueError(
                    f"verdict.controls[{control_id!r}] must be one of {sorted(CONTROL_STATUSES)}"
                )
    elif event_type == "run.stop":
        cause = event["cause"]
        if not isinstance(cause, str) or cause not in STOP_CAUSES:
            raise ValueError(f"run.stop.cause must be one of {sorted(STOP_CAUSES)}")
    elif event_type == "run.seal":
        calls = event["calls"]
        if not isinstance(calls, list):
            raise ValueError("run.seal.calls must be a list")
        seen_calls: set[str] = set()
        for call_id in calls:
            _require_id(call_id, "run.seal.calls item")
            if call_id in seen_calls:
                raise ValueError(f"duplicate call in run.seal.calls: {call_id!r}")
            seen_calls.add(call_id)
        gaps = event["gaps"]
        if not isinstance(gaps, dict):
            raise ValueError("run.seal.gaps must be a dict")
        for metric, reason in gaps.items():
            if not isinstance(metric, str) or metric not in GAP_METRICS:
                raise ValueError(f"unknown gap metric: {metric!r}")
            _require_id(reason, f"run.seal.gaps[{metric!r}]", path_safe=True)
    elif event_type == "read.delivered":
        _require_int(event["bytes"], "read.delivered.bytes", min_value=0)
    elif event_type == "cost":
        _require_id(event["item"], "cost.item")
        _require_int(event["micros"], "cost.micros", min_value=0)
    elif event_type == "feel":
        _require_id(event["rater"], "feel.rater")
        _require_int(event["score"], "feel.score", min_value=1, max_value=5)


def _dedupe_and_validate_events(raw_events: Any) -> list[dict[str, Any]]:
    if not isinstance(raw_events, list) or not raw_events:
        raise ValueError("run.events must be a non-empty list")

    seen_by_id: dict[str, dict[str, Any]] = {}
    events: list[dict[str, Any]] = []
    for raw in raw_events:
        validate_event(raw)
        event_id = raw["id"]
        prev = seen_by_id.get(event_id)
        if prev is not None:
            if prev.keys() != raw.keys() or prev != raw:
                raise ValueError(f"conflicting duplicate event id: {event_id!r}")
            continue
        seen_by_id[event_id] = raw
        events.append(raw)
    return events


def validate_header(run: dict[str, Any]) -> None:
    """Validate metadata before either recording or importing a run."""
    _require_keys(run, HEADER, frozenset(), "run")
    _require_bool(run["synthetic"], "run.synthetic")
    schema = _require_int(run["schema"], "run.schema", min_value=1)
    if schema != SCHEMA_VERSION:
        raise ValueError(f"unsupported schema version: {schema}")

    _require_id(run["round"], "run.round", path_safe=True)
    _require_id(run["runId"], "run.runId", path_safe=True)
    if run["runId"].lower() in {"summary.json", "benchmark.xlsx"}:
        raise ValueError("reserved output name")

    task = run["task"]
    if not isinstance(task, str) or task not in TASKS:
        raise ValueError(f"run.task must be one of {sorted(TASKS)}")

    arm = run["arm"]
    if not isinstance(arm, str) or arm not in ARMS:
        raise ValueError(f"run.arm must be one of {sorted(ARMS)}")

    order = _require_int(run["order"], "run.order", min_value=1)
    if order not in ORDERS:
        raise ValueError(f"run.order must be one of {sorted(ORDERS)}")

    raw_controls = run["controls"]
    if not isinstance(raw_controls, list):
        raise ValueError("run.controls must be a list")
    if not raw_controls and task != "B0":
        raise ValueError("change tasks require at least one control")
    for ctrl in raw_controls:
        _require_id(ctrl, "run.controls item")
    if len(set(raw_controls)) != len(raw_controls):
        raise ValueError("duplicate control")


def fold(run: dict[str, Any]) -> dict[str, Any]:
    """Fold a sealed benchmark run into the 17-field Runs row."""
    _require_keys(run, HEADER | {"events"}, frozenset({"expected"}), "run")
    validate_header({key: run[key] for key in HEADER})
    run_id, task, arm, order = run["runId"], run["task"], run["arm"], run["order"]
    declared_controls = set(run["controls"])
    events = _dedupe_and_validate_events(run["events"])

    # Enforce lifecycle framing and monotonic timestamps.
    if events[0]["type"] != "run.start":
        raise ValueError("first event must be run.start")
    if events[-1]["type"] != "run.seal":
        raise ValueError("last event must be run.seal")

    stop_event: dict[str, Any] | None = None
    seal_event = events[-1]
    gaps: dict[str, str] = seal_event["gaps"]
    edits_tracked = "EditedLines" not in gaps

    prev_ms = 0
    for idx, event in enumerate(events):
        ms = event["ms"]
        if ms < prev_ms:
            raise ValueError(f"non-monotonic timestamp on event {event['id']!r}")
        prev_ms = ms

        etype = event["type"]
        if etype == "run.start" and idx != 0:
            raise ValueError("multiple run.start events")
        if etype == "run.seal" and idx != len(events) - 1:
            raise ValueError("multiple run.seal events")
        if etype == "run.stop":
            if stop_event is not None:
                raise ValueError("multiple run.stop events")
            stop_event = event
        elif stop_event is not None and etype != "run.seal" and etype not in POST_STOP_TYPES:
            raise ValueError(f"event {etype!r} cannot appear after run.stop")

    if stop_event is None:
        raise ValueError("missing run.stop event")

    # Fold events in order while checking references, revisions, and consistency.
    seen_events: dict[str, dict[str, Any]] = {}
    known_edit_revs: set[int] = {0}
    last_edit_rev = 0
    last_submit_rev = 0

    first_related_edit: dict[str, Any] | None = None
    feedback_ms: int | None = None

    edited_lines = 0
    read_bytes_total = 0
    has_read_event = False
    interventions = 0
    playable_ms: int | None = None

    usage_by_call: dict[str, dict[str, Any]] = {}
    cost_by_item: dict[str, int] = {}
    feel_by_rater: dict[str, int] = {}

    submits_by_id: dict[str, dict[str, Any]] = {}
    verdict_by_submit: dict[str, dict[str, Any]] = {}
    verdicts: list[dict[str, Any]] = []
    pending_submit_id: str | None = None
    accepted_verdict_seen = False
    false_pass = False
    failed_controls: set[str] = set()
    complete_control_coverage = bool(declared_controls)

    for event in events:
        etype = event["type"]

        if etype == "edit.done":
            if accepted_verdict_seen:
                raise ValueError("cannot edit after an accepted verdict")
            rev = event["rev"]
            if rev <= last_edit_rev:
                raise ValueError(f"edit.done rev must strictly increase: {rev}")
            last_edit_rev = rev
            known_edit_revs.add(rev)
            edited_lines += event["added"] + event["deleted"]
            if event["related"] and first_related_edit is None:
                first_related_edit = event

        elif etype == "check.done":
            rev = event["rev"]
            if edits_tracked and rev not in known_edit_revs:
                raise ValueError(f"check.done references unknown rev: {rev}")

        elif etype == "feedback.delivered":
            ref_id = event["checkEvent"]
            ref = seen_events.get(ref_id)
            if ref is None or ref["type"] not in {"check.done", "verdict"}:
                raise ValueError(
                    f"feedback.delivered references missing or invalid event: {ref_id!r}"
                )
            if event["ms"] < ref["ms"]:
                raise ValueError("feedback.delivered cannot precede its checkEvent")

            if feedback_ms is None and first_related_edit is not None:
                if ref["type"] == "check.done":
                    ref_related = ref.get("related", True)
                    ref_rev = ref["rev"]
                    is_valid_fb = (
                        ref_related
                        and ref["ms"] >= first_related_edit["ms"]
                        and ref_rev >= first_related_edit["rev"]
                    )
                else:
                    sub = submits_by_id[ref["submission"]]
                    is_valid_fb = (
                        ref["ms"] >= first_related_edit["ms"]
                        and sub["rev"] >= first_related_edit["rev"]
                    )
                if is_valid_fb:
                    feedback_ms = event["ms"]

        elif etype == "submit":
            if accepted_verdict_seen:
                raise ValueError("cannot submit after an accepted verdict")
            if pending_submit_id is not None:
                raise ValueError(f"previous submit {pending_submit_id!r} has no verdict")
            rev = event["rev"]
            if rev < last_submit_rev:
                raise ValueError(f"submit rev cannot decrease: {rev}")
            if edits_tracked and rev not in known_edit_revs:
                raise ValueError(f"submit references unknown rev: {rev}")
            last_submit_rev = rev
            submits_by_id[event["id"]] = event
            pending_submit_id = event["id"]

        elif etype == "verdict":
            sub_id = event["submission"]
            sub = submits_by_id.get(sub_id)
            if sub is None:
                raise ValueError(f"verdict references missing submission: {sub_id!r}")
            if sub_id in verdict_by_submit:
                raise ValueError(f"multiple verdicts for submission: {sub_id!r}")
            if event["ms"] < sub["ms"]:
                raise ValueError("verdict cannot precede its submission")

            v_controls: dict[str, str] = event["controls"]
            unknown_controls = set(v_controls.keys()) - declared_controls
            if unknown_controls:
                raise ValueError(f"verdict references unknown controls: {sorted(unknown_controls)}")

            verdict_by_submit[sub_id] = event
            verdicts.append(event)
            if pending_submit_id == sub_id:
                pending_submit_id = None

            if sub["claimsTargetPass"] and event["target"] == "fail":
                false_pass = True

            verdict_complete = True
            all_controls_pass = True
            for ctrl in declared_controls:
                status = v_controls.get(ctrl)
                if status not in {"pass", "fail"}:
                    verdict_complete = False
                    all_controls_pass = False
                elif status == "fail":
                    all_controls_pass = False
                    failed_controls.add(ctrl)

            if not verdict_complete:
                complete_control_coverage = False

            if event["target"] == "pass" and all_controls_pass:
                if accepted_verdict_seen:
                    raise ValueError("multiple passing verdicts")
                accepted_verdict_seen = True

        elif etype == "usage.final":
            call_id = event["call"]
            if call_id in usage_by_call:
                raise ValueError(f"duplicate usage.final for call: {call_id!r}")
            usage_by_call[call_id] = event

        elif etype == "read.delivered":
            has_read_event = True
            read_bytes_total += event["bytes"]

        elif etype == "intervention":
            interventions += 1

        elif etype == "playable":
            if task != "B0":
                raise ValueError("playable event is only valid for task B0")
            if playable_ms is None:
                playable_ms = event["ms"]

        elif etype == "cost":
            item = event["item"]
            if item in cost_by_item:
                raise ValueError(f"duplicate cost item: {item!r}")
            cost_by_item[item] = event["micros"]

        elif etype == "feel":
            if task != "T2":
                raise ValueError("feel event is only valid for task T2")
            rater = event["rater"]
            if rater in feel_by_rater:
                raise ValueError(f"duplicate feel rater: {rater!r}")
            feel_by_rater[rater] = event["score"]

        seen_events[event["id"]] = event

    # Validate stop cause against verdict outcomes.
    cause = stop_event["cause"]
    if cause == "accepted":
        if not accepted_verdict_seen or pending_submit_id is not None:
            raise ValueError("run.stop accepted requires a final passing verdict")
        result = "FIRST" if len(verdicts) == 1 else "RETRY"
    else:
        if accepted_verdict_seen:
            raise ValueError(f"run.stop cause {cause!r} contradicts a passing verdict")
        result = {"failed": "FAIL", "timeout": "TIMEOUT", "blocked": "BLOCKED"}[cause]

    # Reconcile usage against sealed calls list.
    sealed_calls = set(seal_event["calls"])
    unexpected_calls = set(usage_by_call.keys()) - sealed_calls
    if unexpected_calls:
        raise ValueError(f"usage.final references unsealed calls: {sorted(unexpected_calls)}")
    usage_complete = bool(sealed_calls) and set(usage_by_call.keys()) == sealed_calls

    if usage_complete:
        fresh_total = sum(
            (u["input"] - u["cached"]) if u["inputIncludesCached"] else u["input"]
            for u in usage_by_call.values()
        )
        cached_total = sum(u["cached"] for u in usage_by_call.values())
        output_total = sum(u["output"] for u in usage_by_call.values())
    else:
        fresh_total = None
        cached_total = None
        output_total = None

    total_sec = None if "TotalSec" in gaps else _ms_to_sec(stop_event["ms"])
    feedback_sec = (
        None
        if "FeedbackSec" in gaps or feedback_ms is None or first_related_edit is None
        else _ms_to_sec(feedback_ms - first_related_edit["ms"])
    )
    fresh = None if "Fresh" in gaps else fresh_total
    cached = None if "Cached" in gaps else cached_total
    output = None if "Output" in gaps else output_total
    read_bytes = None if "ReadBytes" in gaps or not has_read_event else read_bytes_total
    edited = None if "EditedLines" in gaps else edited_lines

    if (
        "Regressions" in gaps
        or not declared_controls
        or not verdicts
        or pending_submit_id is not None
        or not complete_control_coverage
    ):
        regressions = None
    else:
        regressions = len(failed_controls)

    interventions_out = None if "Interventions" in gaps else interventions
    cost_out = (
        None
        if "Cost" in gaps or not cost_by_item
        else _micros_to_unit(sum(cost_by_item.values()))
    )

    if task != "T2" or "Feel" in gaps or len(feel_by_rater) < 3:
        feel_out: int | float | None = None
    else:
        med = median(feel_by_rater.values())
        feel_out = int(med) if med == int(med) else med

    playable_sec = (
        None
        if task != "B0" or "PlayableSec" in gaps or playable_ms is None
        else _ms_to_sec(playable_ms)
    )

    evidence_parts = [f"{run_id}/report.json"]
    if cause != "accepted":
        evidence_parts.append(f"stop={cause}")
    if false_pass:
        evidence_parts.append("FALSE_PASS")
    missing = dict(gaps)
    if feedback_sec is None:
        missing.setdefault("FeedbackSec", "no_related_edit" if first_related_edit is None else "no_delivery")
    if not usage_complete:
        for column in ("Fresh", "Cached", "Output"):
            missing.setdefault(column, "incomplete_usage" if sealed_calls else "no_usage")
    if not has_read_event:
        missing.setdefault("ReadBytes", "no_delivery_size")
    if regressions is None and declared_controls:
        missing.setdefault("Regressions", "incomplete_controls")
    if not cost_by_item:
        missing.setdefault("Cost", "no_price")
    if task == "T2" and feel_out is None:
        missing.setdefault("Feel", "incomplete_panel")
    if task == "B0" and playable_sec is None:
        missing.setdefault("PlayableSec", "no_motion_observed")
    for metric in GAP_METRIC_ORDER:
        if metric in missing:
            evidence_parts.append(f"{metric}={missing[metric]}")

    return {
        "Task": task,
        "Arm": arm,
        "Order": order,
        "Result": result,
        "TotalSec": total_sec,
        "FeedbackSec": feedback_sec,
        "Fresh": fresh,
        "Cached": cached,
        "Output": output,
        "ReadBytes": read_bytes,
        "EditedLines": edited,
        "Regressions": regressions,
        "Interventions": interventions_out,
        "Cost": cost_out,
        "Feel": feel_out,
        "PlayableSec": playable_sec,
        "Evidence": " | ".join(evidence_parts),
    }
