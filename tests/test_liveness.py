import io
from datetime import UTC, datetime, timedelta

from PIL import Image, ImageDraw

from app.services.liveness import (
    ACTIONS_PER_CHALLENGE,
    ALL_ACTIONS,
    BasicProvider,
    Frame,
    FrameMetrics,
    new_challenge,
    run_liveness,
)

START = datetime(2026, 12, 18, 10, 0, tzinfo=UTC)


def _jpeg(shift: int) -> bytes:
    image = Image.new("RGB", (640, 640), "white")
    draw = ImageDraw.Draw(image)
    draw.ellipse((100 + shift, 100, 400 + shift, 500), fill="black")
    buffer = io.BytesIO()
    image.save(buffer, "JPEG")
    return buffer.getvalue()


def _frame(action: str, index: int, shift: int, **metrics: float) -> Frame:
    values = {"yaw": 0.0, "pitch": 0.0, "smile": 0.1, "left_eye_open": 0.9, "right_eye_open": 0.9}
    values.update(metrics)
    return Frame(
        metrics=FrameMetrics(
            action=action,  # type: ignore[arg-type]
            captured_at=START + timedelta(seconds=5 * index),
            face_count=1,
            **values,
        ),
        content=_jpeg(shift),
    )


def _good_frames() -> list[Frame]:
    return [
        _frame("neutral", 0, 0),
        _frame("turn_left", 1, 120, yaw=30),
        _frame("turn_right", 2, -80, yaw=-28),
        _frame("smile", 3, 60, smile=0.95),
    ]


ACTIONS = ["turn_left", "turn_right", "smile"]


def test_challenge_is_random_and_unique() -> None:
    challenge = new_challenge()
    assert len(challenge) == ACTIONS_PER_CHALLENGE
    assert len(set(challenge)) == ACTIONS_PER_CHALLENGE
    assert set(challenge) <= set(ALL_ACTIONS)


async def test_plain_face_scan_passes_with_one_photo() -> None:
    result = await run_liveness(_good_frames()[:1], [], BasicProvider())
    assert result.passed, result.reason


async def test_plain_face_scan_needs_a_straight_look() -> None:
    frames = _good_frames()[:1]
    frames[0].metrics = frames[0].metrics.model_copy(update={"yaw": 30.0})
    result = await run_liveness(frames, [], BasicProvider())
    assert result.reason == "NEUTRAL_POSE"


async def test_passes_with_valid_frames() -> None:
    result = await run_liveness(_good_frames(), ACTIONS, BasicProvider())
    assert result.passed, result.reason


async def test_wrong_order_fails() -> None:
    result = await run_liveness(_good_frames(), ["smile", "turn_left", "turn_right"], BasicProvider())
    assert result.reason == "CHALLENGE_MISMATCH"


async def test_static_photo_fails() -> None:
    frames = _good_frames()
    for frame in frames:
        frame.content = frames[0].content
    result = await run_liveness(frames, ACTIONS, BasicProvider())
    assert result.reason == "STATIC_IMAGE"


async def test_same_turn_direction_fails() -> None:
    frames = _good_frames()
    frames[2] = _frame("turn_right", 2, -80, yaw=28)
    result = await run_liveness(frames, ACTIONS, BasicProvider())
    assert result.reason == "TURN_DIRECTION"


async def test_no_smile_fails() -> None:
    frames = _good_frames()
    frames[3] = _frame("smile", 3, 60, smile=0.2)
    result = await run_liveness(frames, ACTIONS, BasicProvider())
    assert result.reason == "SMILE_NOT_DETECTED"


async def test_two_faces_fail() -> None:
    frames = _good_frames()
    frames[1].metrics.face_count = 2
    result = await run_liveness(frames, ACTIONS, BasicProvider())
    assert result.reason == "FACE_COUNT"


async def test_not_jpeg_fails() -> None:
    frames = _good_frames()
    frames[0].content = b"\x89PNG fake"
    result = await run_liveness(frames, ACTIONS, BasicProvider())
    assert result.reason == "FRAME_NOT_JPEG"


async def test_too_slow_fails() -> None:
    frames = _good_frames()
    frames[3].metrics.captured_at = START + timedelta(minutes=10)
    result = await run_liveness(frames, ACTIONS, BasicProvider())
    assert result.reason == "FRAME_OUTSIDE_WINDOW"
