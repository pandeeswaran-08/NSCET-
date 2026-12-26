from __future__ import annotations

import json
import re
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException
from loguru import logger

from app.api.deps import get_container
from app.core.config import CameraConfig
from app.schemas.schemas import SettingsData
from app.services.container import Container

router = APIRouter(tags=["settings"])

_SETTINGS_FILE = Path("db/settings.json")
_TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


def _read_persistent_settings() -> dict:
    if _SETTINGS_FILE.exists():
        try:
            return json.loads(_SETTINGS_FILE.read_text(encoding="utf-8"))
        except Exception as e:
            logger.warning(f"Could not read settings file: {e}")
    return {}


def _write_persistent_settings(data: dict) -> None:
    try:
        _SETTINGS_FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp = _SETTINGS_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
        tmp.replace(_SETTINGS_FILE)
    except Exception as e:
        logger.error(f"Could not write settings file: {e}")
        raise HTTPException(500, f"Failed to persist settings: {e}")


@router.get("/settings", response_model=SettingsData)
def get_settings_data(c: Container = Depends(get_container)):
    persisted = _read_persistent_settings()
    cams = []
    if "cameras" in persisted and isinstance(persisted["cameras"], list) and persisted["cameras"]:
        cams = persisted["cameras"]
    elif c.settings.cameras:
        cams = [
            {"id": cam.id, "name": f"Camera {cam.id.upper()}", "url": cam.source, "mode": cam.mode}
            for cam in c.settings.cameras
        ]
    else:
        cams = [
            {"id": "cam-kiosk-1", "name": "Main Entrance Kiosk", "url": "0", "mode": "auto"},
            {"id": "cam-gate-2", "name": "Campus North Gate RTSP", "url": "rtsp://admin:admin@192.168.1.108:554/h264Preview_01_main", "mode": "check_in"},
        ]

    return SettingsData(
        match_threshold=persisted.get("match_threshold", c.settings.match_threshold),
        duplicate_threshold=persisted.get("duplicate_threshold", c.settings.duplicate_threshold),
        confirm_frames=persisted.get("confirm_frames", c.settings.confirm_frames),
        attendance_cooldown_s=persisted.get("attendance_cooldown_s", c.settings.attendance_cooldown_s),
        min_checkout_gap_min=persisted.get("min_checkout_gap_min", c.settings.min_checkout_gap_min),
        late_cutoff=persisted.get("late_cutoff", "09:15"),
        default_mode=persisted.get("default_mode", "auto"),
        cameras=cams,
    )


@router.put("/settings", response_model=SettingsData)
def update_settings_data(payload: SettingsData, c: Container = Depends(get_container)):
    # Functional validation before persisting
    if not (0.2 <= payload.match_threshold <= 0.9):
        raise HTTPException(422, "match_threshold must be between 0.20 and 0.90")
    if not (0.3 <= payload.duplicate_threshold <= 0.95):
        raise HTTPException(422, "duplicate_threshold must be between 0.30 and 0.95")
    if not (1 <= payload.confirm_frames <= 30):
        raise HTTPException(422, "confirm_frames must be between 1 and 30")
    if not (10 <= payload.attendance_cooldown_s <= 3600):
        raise HTTPException(422, "attendance_cooldown_s must be between 10 and 3600")
    if not (5 <= payload.min_checkout_gap_min <= 720):
        raise HTTPException(422, "min_checkout_gap_min must be between 5 and 720")
    if not _TIME_RE.match(payload.late_cutoff.strip()):
        raise HTTPException(422, "late_cutoff must be in 24-hour HH:MM format (e.g. 09:15)")

    seen_ids: set[str] = set()
    for cam in payload.cameras:
        if not cam.id.strip() or not cam.url.strip():
            raise HTTPException(422, "Each camera must have a non-empty id and source URL")
        if cam.id in seen_ids:
            raise HTTPException(422, f"Duplicate camera id: {cam.id}")
        seen_ids.add(cam.id)

    data = payload.model_dump()
    _write_persistent_settings(data)

    # Apply to in-memory container settings
    c.settings.match_threshold = payload.match_threshold
    c.settings.duplicate_threshold = payload.duplicate_threshold
    c.settings.confirm_frames = payload.confirm_frames
    c.settings.attendance_cooldown_s = payload.attendance_cooldown_s
    c.settings.min_checkout_gap_min = payload.min_checkout_gap_min

    # Update cameras
    new_cams = []
    for cam in payload.cameras:
        new_cams.append(
            CameraConfig(
                id=cam.id,
                source=cam.url,
                enabled=True,
                mode=cam.mode if cam.mode in ("auto", "check_in", "check_out") else "auto",
            )
        )
    c.settings.cameras = new_cams

    logger.info("System settings updated and persisted successfully")
    return payload


@router.post("/gallery/rebuild")
def rebuild_gallery(c: Container = Depends(get_container)):
    try:
        c.gallery.rebuild()
        persons_count = c.repo.count_persons()
        return {
            "status": "ok",
            "message": "Face vector gallery rebuilt successfully",
            "gallery_size": c.gallery.size,
            "persons": persons_count,
        }
    except Exception as exc:
        logger.error(f"Gallery rebuild error: {exc}")
        raise HTTPException(500, f"Gallery rebuild failed: {exc}")
