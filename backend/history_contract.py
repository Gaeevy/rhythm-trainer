"""Validate the common v1 record fields while preserving algorithm data."""

import json
import re
from datetime import date
from decimal import Decimal
from sys import float_info
from typing import Any

MAX_SAFE_INTEGER = 2**53 - 1
MAX_TIMESTAMP = 8_640_000_000_000_000
MAX_JSON_DEPTH = 64
MAX_FINITE_NUMBER = Decimal.from_float(float_info.max)
COUNT_FIELDS = (
    "expected",
    "matched",
    "missed",
    "extra",
    "dynamicsTargeted",
    "dynamicsValid",
    "dynamicsOnTarget",
)
SCORE_FIELDS = ("overall", "timing", "consistency", "dynamics")
VELOCITY_CATEGORIES = ("neutral", "accent", "ghost")


def decode_json(body: bytes | str) -> Any:
    """Parse JSON without rounding numbers inside stored or unknown fields."""

    def unique_object(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
        result = dict(pairs)
        if len(result) != len(pairs):
            raise ValueError("Duplicate JSON member.")
        return result

    def reject_constant(value: str) -> None:
        raise ValueError("Invalid JSON number.")

    return json.loads(
        body, parse_float=Decimal, parse_constant=reject_constant, object_pairs_hook=unique_object
    )


def encode_json(value: Any, depth: int = 0) -> str:
    """Serialize a decoded value compactly, keeping decimal numbers as JSON numbers."""
    if depth > MAX_JSON_DEPTH:
        raise ValueError("Practice session is nested too deeply.")
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, dict):
        return (
            "{"
            + ",".join(
                json.dumps(key) + ":" + encode_json(item, depth + 1) for key, item in value.items()
            )
            + "}"
        )
    if isinstance(value, list):
        return "[" + ",".join(encode_json(item, depth + 1) for item in value) + "]"
    return json.dumps(value, separators=(",", ":"), allow_nan=False)


def nonempty(value: Any) -> bool:
    return isinstance(value, str) and bool(value.strip())


def number(value: Any) -> bool:
    return type(value) in (int, Decimal)


def valid_count(value: Any, minimum: int = 0, maximum: int = MAX_SAFE_INTEGER) -> bool:
    return number(value) and minimum <= value <= maximum and value == int(value)


def valid_score(value: Any) -> bool:
    return value is None or (number(value) and 0 <= value <= Decimal("100.0000000001"))


def finite_number(value: Any) -> bool:
    return number(value) and Decimal(value).copy_abs() <= MAX_FINITE_NUMBER


def valid_date(value: Any) -> bool:
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        return False
    # The browser calendar accepts year zero. It has the same leap days as 2000.
    try:
        date.fromisoformat("2000" + value[4:] if value.startswith("0000") else value)
    except ValueError:
        return False
    return True


def valid_counts(counts: Any) -> bool:
    return (
        isinstance(counts, dict)
        and all(valid_count(counts.get(key)) for key in COUNT_FIELDS)
        and counts["expected"] == counts["matched"] + counts["missed"]
        and counts["dynamicsOnTarget"]
        <= counts["dynamicsValid"]
        <= min(counts["dynamicsTargeted"], counts["matched"])
        and counts["dynamicsTargeted"] <= counts["expected"]
    )


def valid_velocity(sample: Any) -> bool:
    if not isinstance(sample, dict) or not all(
        valid_count(sample.get(key)) for key in ("count", "sum", "sumSquares")
    ):
        return False
    low, high = sample.get("min", False), sample.get("max", False)
    count = sample["count"]
    if count == 0:
        return low is high is None and sample["sum"] == sample["sumSquares"] == 0
    return (
        valid_count(low, 1, 127)
        and valid_count(high, 1, 127)
        and count * low <= sample["sum"] <= count * high
        and count * low**2 <= sample["sumSquares"] <= count * high**2
    )


def valid_instrument(stats: Any) -> bool:
    if not isinstance(stats, dict) or not valid_counts(stats.get("counts")):
        return False
    if (
        "timing" not in stats
        or not valid_score(stats["timing"])
        or not valid_score(stats.get("stability"))
    ):
        return False
    errors, velocities = stats.get("timingErrorsMs"), stats.get("velocities")
    matched = stats["counts"]["matched"]
    return (
        isinstance(errors, dict)
        and valid_count(errors.get("count"))
        and errors["count"] == matched
        and all(finite_number(errors.get(key)) for key in ("sum", "absoluteSum", "sumSquares"))
        and errors["absoluteSum"] >= Decimal(errors["sum"]).copy_abs()
        and errors["sumSquares"] >= 0
        and (matched > 0 or errors["absoluteSum"] == errors["sumSquares"] == 0)
        and isinstance(velocities, dict)
        and all(valid_velocity(velocities.get(key)) for key in VELOCITY_CATEGORIES)
        and sum(velocities[key]["count"] for key in VELOCITY_CATEGORIES) <= matched
    )


def invalid_field(session: Any) -> str | None:
    """Return a common field that violates the storage contract, if any."""
    if not isinstance(session, dict):
        return "session"
    for field in ("id", "lessonId", "lessonTitle", "lessonRevision", "terminationReason"):
        if not nonempty(session.get(field)):
            return field
    session_id = session["id"]
    if "\0" in session_id or any(0xD800 <= ord(char) <= 0xDFFF for char in session_id):
        return "id"

    for field in ("startedAt", "endedAt"):
        if not valid_count(session.get(field), maximum=MAX_TIMESTAMP):
            return field
    if session["endedAt"] < session["startedAt"]:
        return "endedAt"
    for field in ("activeDurationMs", "assessedDurationMs", "loggedDurationMs"):
        if not valid_count(session.get(field)):
            return field
    free_play = session["lessonId"] == "free-play"
    if free_play:
        if (
            not session["loggedDurationMs"]
            or session["loggedDurationMs"] != session["activeDurationMs"]
            or session["activeDurationMs"] != session["endedAt"] - session["startedAt"]
            or session["assessedDurationMs"] != 0
        ):
            return "loggedDurationMs"
    elif (
        not session["loggedDurationMs"]
        <= session["assessedDurationMs"]
        <= session["activeDurationMs"]
    ):
        return "loggedDurationMs"
    if not valid_date(session.get("practiceDate")):
        return "practiceDate"
    days = session.get("durationByDate")
    if (
        not isinstance(days, dict)
        or not all(valid_date(day) and valid_count(ms, 1) for day, ms in days.items())
        or sum(days.values()) != session["loggedDurationMs"]
        or (session["loggedDurationMs"] > 0 and session["practiceDate"] not in days)
    ):
        return "durationByDate"

    if free_play:
        if not valid_count(session.get("bpm"), 20, 300):
            return "bpm"
        for field in ("mastery", "scoringVersion", "liveScores", "sessionScores", "instruments"):
            if field in session:
                return field
        return None

    if not valid_count(session.get("completedBars")):
        return "completedBars"
    if not valid_count(session.get("completedLoops"), maximum=session["completedBars"]):
        return "completedLoops"
    if not valid_count(session.get("bpm"), 20, 300):
        return "bpm"
    if not valid_count(session.get("scoringVersion"), 1):
        return "scoringVersion"
    if not isinstance(session.get("fullLessonConfiguration"), bool):
        return "fullLessonConfiguration"
    if session.get("inputMode") not in ("midi", "keyboard", "mixed"):
        return "inputMode"

    for field in ("liveScores", "sessionScores"):
        scores = session.get(field)
        if (
            not isinstance(scores, dict)
            or not all(key in scores and valid_score(scores[key]) for key in SCORE_FIELDS)
            or not valid_score(scores.get("stability"))
        ):
            return field

    counts = session.get("counts")
    if not valid_counts(counts) or not valid_count(counts.get("simultaneousGroups")):
        return "counts"
    enabled = session.get("enabledInstruments")
    if not isinstance(enabled, list) or not enabled or not all(map(nonempty, enabled)):
        return "enabledInstruments"
    if len(set(enabled)) != len(enabled):
        return "enabledInstruments"
    instruments = session.get("instruments")
    if (
        not isinstance(instruments, dict)
        or set(instruments) != set(enabled)
        or not all(map(valid_instrument, instruments.values()))
        or any(
            sum(stats["counts"][key] for stats in instruments.values()) != counts[key]
            for key in COUNT_FIELDS
        )
    ):
        return "instruments"

    assessment = session.get("assessment")
    if not isinstance(assessment, dict) or not all(
        finite_number(assessment.get(key))
        for key in ("toleranceMs", "matchingWindowMs", "latencyOffsetMs")
    ):
        return "assessment"
    if not (
        assessment["matchingWindowMs"] > 0
        and 0 <= assessment["toleranceMs"] <= assessment["matchingWindowMs"]
        and isinstance(assessment.get("dynamicsByInstrument"), dict)
    ):
        return "assessment"
    for instrument in enabled:
        thresholds = assessment["dynamicsByInstrument"].get(instrument)
        if (
            not isinstance(thresholds, dict)
            or not valid_count(thresholds.get("ghostMaxVelocity"), 1, 127)
            or not valid_count(thresholds.get("accentMinVelocity"), 1, 127)
            or thresholds["ghostMaxVelocity"] >= thresholds["accentMinVelocity"]
        ):
            return "assessment"
    if "mastery" in session:
        mastery = session["mastery"]
        if not isinstance(mastery, dict) or not valid_count(mastery.get("policyVersion"), 1):
            return "mastery"
    return None


def normalize_stability(session: dict[str, Any]) -> None:
    """Match the v1 import comparison for absent and null Stability scores."""
    if session["lessonId"] == "free-play":
        return
    for scores in (
        session["liveScores"],
        session["sessionScores"],
        *session["instruments"].values(),
    ):
        scores.setdefault("stability", None)


def same_json(left: Any, right: Any) -> bool:
    """Compare JSON values with unordered objects and distinct boolean and numeric types."""
    if number(left) and number(right):
        return left == right
    if type(left) is not type(right):
        return False
    if isinstance(left, dict):
        return left.keys() == right.keys() and all(
            same_json(value, right[key]) for key, value in left.items()
        )
    if isinstance(left, list):
        return len(left) == len(right) and all(map(same_json, left, right))
    return left == right
