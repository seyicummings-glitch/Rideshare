"""Face liveness checks.

Flow:
1. The server issues a challenge that expires after 3 minutes. It holds
   ACTIONS_PER_CHALLENGE random moves (turn left, smile, ...); with 0 the
   check is a plain face scan: one live photo, looking at the camera.
2. The app scans with the front camera only and keeps one photo looking
   straight at the camera, plus one photo per move if any were asked.
3. The server checks the photos and asks the configured provider to verify
   the poses and that every photo shows the same person.

Providers:
- "basic": structural checks plus the on-device ML Kit readings. For
  development only; refused in production by the settings.
- "rekognition": AWS Rekognition DetectFaces + CompareFaces re-checks every
  pose and identity on the server.
- "server": Google MediaPipe Face Landmarker runs on this server and measures
  every photo itself, so the app only sends photos (no on-device readings
  are trusted). Used by the Expo app, which has no on-device face detection.
"""

import asyncio
import io
import logging
import math
import secrets
import threading
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Literal, Protocol

from PIL import Image, ImageOps, UnidentifiedImageError
from pydantic import BaseModel, Field

from app.core.config import Settings

logger = logging.getLogger("rideshare.liveness")

ChallengeAction = Literal["turn_left", "turn_right", "smile", "look_up"]
FrameAction = Literal["neutral", "turn_left", "turn_right", "smile", "look_up"]

ALL_ACTIONS: tuple[ChallengeAction, ...] = ("turn_left", "turn_right", "smile", "look_up")
ACTIONS_PER_CHALLENGE = 0  # a plain face scan, no moves to follow
CHALLENGE_TTL_SECONDS = 180

MAX_FRAME_BYTES = 5 * 1024 * 1024
MIN_FRAME_SIDE = 400

YAW_MIN_TURN = 20.0      # degrees for turn_left / turn_right
PITCH_MIN_UP = 12.0      # degrees for look_up
NEUTRAL_MAX_ANGLE = 12.0
SMILE_MIN = 0.7
EYES_OPEN_MIN = 0.5
MIN_FRAME_DIFFERENCE = 4  # Hamming distance between average hashes

EDITING_SOFTWARE_MARKERS = (
    "photoshop", "gimp", "lightroom", "snapseed", "facetune", "picsart",
    "canva", "midjourney", "stable diffusion", "dall", "firefly",
)


def new_challenge() -> list[ChallengeAction]:
    pool = list(ALL_ACTIONS)
    chosen: list[ChallengeAction] = []
    for _ in range(ACTIONS_PER_CHALLENGE):
        chosen.append(pool.pop(secrets.randbelow(len(pool))))
    return chosen


class FrameMetrics(BaseModel):
    """Readings for one photo: from ML Kit on the device, or measured by the server.

    With the "server" provider the app sends only `action` and `captured_at`.
    """

    action: FrameAction
    captured_at: datetime
    face_count: int | None = Field(default=None, ge=0, le=10)
    yaw: float | None = Field(default=None, ge=-90, le=90)
    pitch: float | None = Field(default=None, ge=-90, le=90)
    smile: float | None = Field(default=None, ge=0, le=1)
    left_eye_open: float | None = Field(default=None, ge=0, le=1)
    right_eye_open: float | None = Field(default=None, ge=0, le=1)


class LivenessSubmission(BaseModel):
    frames: list[FrameMetrics] = Field(min_length=1, max_length=len(ALL_ACTIONS) + 1)


@dataclass
class Frame:
    metrics: FrameMetrics
    content: bytes


@dataclass
class LivenessResult:
    passed: bool
    reason: str | None = None
    scores: dict[str, Any] = field(default_factory=dict)


class LivenessError(Exception):
    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


# ---------------------------------------------------------------------------
# Checks shared by every provider
# ---------------------------------------------------------------------------


def _average_hash(image: Image.Image) -> int:
    small = image.convert("L").resize((8, 8), Image.Resampling.LANCZOS)
    pixels = list(small.getdata())
    mean = sum(pixels) / len(pixels)
    bits = 0
    for value in pixels:
        bits = (bits << 1) | (1 if value >= mean else 0)
    return bits


def _hamming(a: int, b: int) -> int:
    return (a ^ b).bit_count()


def _software_tag(image: Image.Image) -> str:
    try:
        exif = image.getexif()
    except Exception:  # noqa: BLE001 - malformed EXIF is treated as absent
        return ""
    return str(exif.get(0x0131, "")).lower()  # 0x0131 = Software


def check_frames_structure(
    frames: list[Frame],
    expected_actions: list[str],
    max_span_seconds: int = CHALLENGE_TTL_SECONDS,
) -> dict[str, Any]:
    expected = ["neutral", *expected_actions]
    if [f.metrics.action for f in frames] != expected:
        raise LivenessError("CHALLENGE_MISMATCH")

    hashes: list[int] = []
    previous_time: datetime | None = None
    for frame in frames:
        if len(frame.content) > MAX_FRAME_BYTES:
            raise LivenessError("FRAME_TOO_LARGE")
        if not frame.content.startswith(b"\xff\xd8"):
            raise LivenessError("FRAME_NOT_JPEG")
        try:
            image = Image.open(io.BytesIO(frame.content))
            image.load()
        except (UnidentifiedImageError, OSError) as exc:
            raise LivenessError("FRAME_UNREADABLE") from exc
        if image.format != "JPEG":
            raise LivenessError("FRAME_NOT_JPEG")
        if min(image.size) < MIN_FRAME_SIDE:
            raise LivenessError("FRAME_TOO_SMALL")
        software = _software_tag(image)
        if any(marker in software for marker in EDITING_SOFTWARE_MARKERS):
            raise LivenessError("EDITED_IMAGE")
        hashes.append(_average_hash(image))

        # Device clocks can be off, so only relative times are checked. The
        # session itself expires on the server after CHALLENGE_TTL_SECONDS.
        captured = frame.metrics.captured_at
        if previous_time and captured < previous_time:
            raise LivenessError("FRAME_ORDER")
        previous_time = captured

        if frame.metrics.face_count is None:
            raise LivenessError("METRICS_MISSING")
        if frame.metrics.face_count != 1:
            raise LivenessError("FACE_COUNT")

    span = (frames[-1].metrics.captured_at - frames[0].metrics.captured_at).total_seconds()
    if span > max_span_seconds:
        raise LivenessError("FRAME_OUTSIDE_WINDOW")

    # Photos of a still picture or a frozen screen barely change between poses.
    # A smile alone hardly changes the whole picture, so only the biggest change
    # counts: a real head turn always moves it well past the limit.
    differences = [_hamming(hashes[0], h) for h in hashes[1:]]
    if differences and max(differences) < MIN_FRAME_DIFFERENCE:
        raise LivenessError("STATIC_IMAGE")
    return {"frame_differences": differences}


def check_client_metrics(frames: list[Frame], smile_min: float = SMILE_MIN) -> dict[str, Any]:
    """Validate the readings (on-device or server-measured) against the requested actions."""
    yaws: dict[str, float] = {}
    for frame in frames:
        m = frame.metrics
        if m.yaw is None or m.pitch is None:
            raise LivenessError("METRICS_MISSING")
        if m.action == "neutral":
            if abs(m.yaw) > NEUTRAL_MAX_ANGLE or abs(m.pitch) > NEUTRAL_MAX_ANGLE:
                raise LivenessError("NEUTRAL_POSE")
            eyes = [e for e in (m.left_eye_open, m.right_eye_open) if e is not None]
            if eyes and min(eyes) < EYES_OPEN_MIN:
                raise LivenessError("EYES_CLOSED")
        elif m.action in ("turn_left", "turn_right"):
            if abs(m.yaw) < YAW_MIN_TURN:
                raise LivenessError("TURN_NOT_DETECTED")
            yaws[m.action] = m.yaw
        elif m.action == "look_up":
            if abs(m.pitch) < PITCH_MIN_UP:
                raise LivenessError("LOOK_UP_NOT_DETECTED")
        elif m.action == "smile":
            if m.smile is None or m.smile < smile_min:
                raise LivenessError("SMILE_NOT_DETECTED")
    # Mirroring differs between devices, so only require opposite directions.
    if len(yaws) == 2 and (yaws["turn_left"] > 0) == (yaws["turn_right"] > 0):
        raise LivenessError("TURN_DIRECTION")
    return {"client_yaw": yaws}


# ---------------------------------------------------------------------------
# Providers
# ---------------------------------------------------------------------------


class LivenessProvider(Protocol):
    name: str

    async def verify(self, frames: list[Frame]) -> LivenessResult: ...


class BasicProvider:
    name = "basic"

    async def verify(self, frames: list[Frame]) -> LivenessResult:
        scores = check_client_metrics(frames)
        return LivenessResult(passed=True, scores=scores)


class RekognitionProvider:
    name = "rekognition"

    def __init__(self, settings: Settings) -> None:
        import boto3

        self._client = boto3.client(
            "rekognition",
            region_name=settings.aws_region,
            aws_access_key_id=settings.aws_access_key_id,
            aws_secret_access_key=settings.aws_secret_access_key,
        )
        self._threshold = settings.face_match_threshold

    def _detect(self, content: bytes) -> dict[str, Any]:
        response = self._client.detect_faces(Image={"Bytes": content}, Attributes=["ALL"])
        faces = response.get("FaceDetails", [])
        if len(faces) != 1:
            raise LivenessError("FACE_COUNT")
        face = faces[0]
        if face.get("Confidence", 0) < 95:
            raise LivenessError("FACE_UNCLEAR")
        if face.get("Quality", {}).get("Sharpness", 0) < 15:
            raise LivenessError("FACE_BLURRY")
        return face

    def _similarity(self, source: bytes, target: bytes) -> float:
        response = self._client.compare_faces(
            SourceImage={"Bytes": source},
            TargetImage={"Bytes": target},
            SimilarityThreshold=0,
        )
        matches = response.get("FaceMatches", [])
        return max((m.get("Similarity", 0.0) for m in matches), default=0.0)

    def _verify_sync(self, frames: list[Frame]) -> LivenessResult:
        check_client_metrics(frames)
        yaws: dict[str, float] = {}
        similarities: list[float] = []
        neutral = frames[0].content
        for frame in frames:
            face = self._detect(frame.content)
            pose = face.get("Pose", {})
            yaw, pitch = float(pose.get("Yaw", 0)), float(pose.get("Pitch", 0))
            action = frame.metrics.action
            if action == "neutral":
                if abs(yaw) > NEUTRAL_MAX_ANGLE or abs(pitch) > NEUTRAL_MAX_ANGLE:
                    raise LivenessError("NEUTRAL_POSE")
                if not face.get("EyesOpen", {}).get("Value", True):
                    raise LivenessError("EYES_CLOSED")
                continue
            if action in ("turn_left", "turn_right"):
                if abs(yaw) < YAW_MIN_TURN:
                    raise LivenessError("TURN_NOT_DETECTED")
                yaws[action] = yaw
            elif action == "look_up" and abs(pitch) < PITCH_MIN_UP:
                raise LivenessError("LOOK_UP_NOT_DETECTED")
            elif action == "smile" and not face.get("Smile", {}).get("Value", False):
                raise LivenessError("SMILE_NOT_DETECTED")
            similarity = self._similarity(neutral, frame.content)
            if similarity < self._threshold:
                raise LivenessError("DIFFERENT_PERSON")
            similarities.append(similarity)
        if len(yaws) == 2 and (yaws["turn_left"] > 0) == (yaws["turn_right"] > 0):
            raise LivenessError("TURN_DIRECTION")
        return LivenessResult(
            passed=True, scores={"server_yaw": yaws, "similarity": similarities}
        )

    async def verify(self, frames: list[Frame]) -> LivenessResult:
        return await asyncio.to_thread(self._verify_sync, frames)


SERVER_SMILE_MIN = 0.5    # MediaPipe smile blendshape (0..1); a clear smile scores well above
SERVER_MAX_SIDE = 1280    # photos are shrunk before analysis, for speed


class ServerProvider:
    """Measures each photo on this server with MediaPipe Face Landmarker."""

    name = "server"

    def __init__(self, settings: Settings) -> None:
        from mediapipe.tasks.python import BaseOptions, vision

        options = vision.FaceLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=settings.face_model_path),
            running_mode=vision.RunningMode.IMAGE,
            num_faces=2,  # 2 so that a second person in the photo is noticed
            output_face_blendshapes=True,
            output_facial_transformation_matrixes=True,
        )
        self._landmarker = vision.FaceLandmarker.create_from_options(options)
        self._lock = threading.Lock()

    def read_face(self, content: bytes) -> dict[str, Any]:
        """Face count, head angles, smile and eyes measured in one photo."""
        import mediapipe as mp
        import numpy as np

        try:
            image = ImageOps.exif_transpose(Image.open(io.BytesIO(content))).convert("RGB")
        except (UnidentifiedImageError, OSError) as exc:
            raise LivenessError("FRAME_UNREADABLE") from exc
        image.thumbnail((SERVER_MAX_SIDE, SERVER_MAX_SIDE))
        mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.asarray(image))
        with self._lock:
            result = self._landmarker.detect(mp_image)

        count = len(result.face_landmarks)
        reading: dict[str, Any] = {"face_count": count, "yaw": 0.0, "pitch": 0.0}
        if count == 1:
            yaw, pitch = _angles(np.asarray(result.facial_transformation_matrixes[0]))
            shapes = {c.category_name: c.score for c in result.face_blendshapes[0]}
            reading.update(
                yaw=yaw,
                pitch=pitch,
                smile=(shapes.get("mouthSmileLeft", 0) + shapes.get("mouthSmileRight", 0)) / 2,
                left_eye_open=1 - shapes.get("eyeBlinkLeft", 0),
                right_eye_open=1 - shapes.get("eyeBlinkRight", 0),
            )
        return reading

    def _measure_one(self, frame: Frame) -> Frame:
        update = self.read_face(frame.content)
        return Frame(metrics=frame.metrics.model_copy(update=update), content=frame.content)

    async def measure(self, frames: list[Frame]) -> list[Frame]:
        measured = await asyncio.to_thread(lambda: [self._measure_one(f) for f in frames])
        for f in measured:
            m = f.metrics
            logger.warning(
                "face check %s: faces=%s yaw=%.1f pitch=%.1f smile=%.2f",
                m.action, m.face_count, m.yaw or 0, m.pitch or 0, m.smile or 0,
            )
        return measured

    async def verify(self, frames: list[Frame]) -> LivenessResult:
        scores = check_client_metrics(frames, smile_min=SERVER_SMILE_MIN)
        scores["measured"] = [
            {
                "action": f.metrics.action,
                "yaw": round(f.metrics.yaw or 0, 1),
                "pitch": round(f.metrics.pitch or 0, 1),
                "smile": round(f.metrics.smile or 0, 2),
            }
            for f in frames
        ]
        return LivenessResult(passed=True, scores=scores)


def pose_matches(reading: dict[str, Any]) -> list[str]:
    """Which poses one live reading shows, with a small safety margin over the
    limits that the final check uses (so a photo kept here passes there)."""
    if reading.get("face_count") != 1:
        return []
    yaw, pitch = reading["yaw"], reading["pitch"]
    smile = reading.get("smile") or 0.0
    eyes = min(reading.get("left_eye_open") or 0.0, reading.get("right_eye_open") or 0.0)
    matches: list[str] = []
    straight = max(abs(yaw), abs(pitch)) <= NEUTRAL_MAX_ANGLE - 2
    if straight and eyes >= EYES_OPEN_MIN:
        matches.append("neutral")
    if abs(yaw) >= YAW_MIN_TURN + 5:
        matches.append("turn")
    if abs(pitch) >= PITCH_MIN_UP + 3:
        matches.append("look_up")
    if smile >= SERVER_SMILE_MIN + 0.1:
        matches.append("smile")
    return matches


def _angles(matrix: Any) -> tuple[float, float]:
    """Yaw and pitch in degrees from MediaPipe's 4x4 face transformation matrix."""
    r = matrix[:3, :3]
    pitch = math.degrees(math.atan2(r[2][1], r[2][2]))
    yaw = math.degrees(math.asin(max(-1.0, min(1.0, -r[2][0]))))
    return max(-90.0, min(90.0, yaw)), max(-90.0, min(90.0, pitch))


_provider: LivenessProvider | None = None


def get_provider(settings: Settings) -> LivenessProvider:
    global _provider
    if _provider is None:
        if settings.liveness_provider == "rekognition":
            _provider = RekognitionProvider(settings)
        elif settings.liveness_provider == "server":
            _provider = ServerProvider(settings)
        else:
            _provider = BasicProvider()
    return _provider


async def run_liveness(
    frames: list[Frame],
    expected_actions: list[str],
    provider: LivenessProvider,
) -> LivenessResult:
    try:
        measure = getattr(provider, "measure", None)
        if measure is not None:
            # The server measures every photo itself; nothing the app reported is used.
            frames = await measure(frames)
        structure = check_frames_structure(frames, expected_actions)
        result = await provider.verify(frames)
    except LivenessError as exc:
        return LivenessResult(passed=False, reason=exc.reason)
    result.scores.update(structure)
    return result
