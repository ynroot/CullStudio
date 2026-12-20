from __future__ import annotations

from typing import Dict, List, Literal, Optional
from pydantic import BaseModel, Field

CullingMode = Literal["automated", "ai_assisted", "manual"]
SessionProfile = Literal[
    "auto", "portrait", "wedding_event", "landscape", "sports_action", "product"
]
SceneCategory = Literal[
    "portrait", "wedding_event", "landscape", "sports_action", "product"
]
Aggressiveness = Literal["conservative", "balanced", "aggressive"]
AIStatus = Literal[
    "pending", "selected", "duplicate", "blurry", "closed_eyes", "bad_exposure", "accidental"
]
UserFlag = Literal["none", "pick", "reject"]
ColorLabel = Literal["none", "red", "yellow", "green", "blue", "purple"]


class CullingSettings(BaseModel):
    culling_mode: CullingMode = "automated"
    session_profile: SessionProfile = "auto"
    aggressiveness: Aggressiveness = "balanced"
    duplicate_similarity_threshold: float = Field(0.86, ge=0.5, le=0.99)
    duplicate_time_window_sec: float = Field(12.0, ge=0.0, le=120.0)
    closed_eyes_tolerance: float = Field(0.48, ge=0.1, le=0.95)
    sharpness_min_threshold: float = Field(40.0, ge=0.0, le=95.0)
    eye_sharpness_threshold: float = Field(40.0, ge=0.0, le=95.0)
    require_detected_eyes: bool = False
    max_keepers_per_stack: int = Field(1, ge=1, le=10)
    keep_singletons_even_if_soft: bool = False
    exposure_reject_threshold: float = Field(25.0, ge=0.0, le=80.0)
    group_raw_jpeg_pairs: bool = True


class CreateAlbumRequest(BaseModel):
    name: Optional[str] = None
    folder_path: str
    include_subfolders: bool = True
    selected_files: Optional[List[str]] = Field(None, max_length=200000)
    settings: CullingSettings = Field(default_factory=CullingSettings)


class InspectFolderRequest(BaseModel):
    folder_path: str
    include_subfolders: bool = True
    selected_files: Optional[List[str]] = Field(None, max_length=200000)


class InspectFolderResponse(BaseModel):
    exists: bool
    is_dir: bool
    resolved_path: str
    folder_name: str
    total_photos: int
    top_level_photos: int
    raw_count: int
    standard_count: int
    selected_count: int
    message: str


class BrowseFolderEntry(BaseModel):
    name: str
    path: str
    photo_count: int = 0


class BrowseFoldersResponse(BaseModel):
    current_path: str
    parent_path: Optional[str] = None
    quick_roots: List[BrowseFolderEntry] = Field(default_factory=list)
    directories: List[BrowseFolderEntry] = Field(default_factory=list)


class FaceOut(BaseModel):
    id: int
    face_index: int
    bbox_norm: List[float]
    crop_url: Optional[str] = None
    left_eye_crop_url: Optional[str] = None
    right_eye_crop_url: Optional[str] = None
    blink_left: float
    blink_right: float
    eyes_closed: bool
    smile_score: float
    jaw_open: float
    eye_sharpness: float
    face_sharpness: float
    face_exposure: float


class PhotoOut(BaseModel):
    id: int
    album_id: int
    file_path: str
    paired_raw_path: Optional[str] = None
    file_name: str
    extension: str
    is_raw: bool
    width: int
    height: int
    thumb_url: Optional[str] = None
    preview_url: Optional[str] = None
    captured_at: Optional[str] = None
    captured_ts: float = 0.0
    camera_model: str = ""
    lens_model: str = ""
    iso: Optional[int] = None
    aperture: Optional[float] = None
    shutter_speed: str = ""
    focal_length: Optional[float] = None

    # AI analysis metrics
    analyzed: bool = False
    detected_category: str = "portrait"
    detected_category_confidence: float = 0.0
    category_correction: Optional[SceneCategory] = None
    person_correction: Optional[bool] = None
    learned_category: Optional[SceneCategory] = None
    learned_category_similarity: Optional[float] = None
    learned_person: Optional[bool] = None
    learned_person_similarity: Optional[float] = None
    overall_score: float = 0.0
    global_sharpness: float = 0.0
    subject_sharpness: float = 0.0
    eye_sharpness: float = 0.0
    eyes_open_score: float = 100.0
    expression_score: float = 50.0
    exposure_score: float = 50.0
    composition_score: float = 50.0
    motion_blur_ratio: float = 0.0
    clipped_highlights_pct: float = 0.0
    crushed_shadows_pct: float = 0.0
    has_closed_eyes: bool = False
    has_person: bool = False
    person_sharpness: Optional[float] = None
    face_count: int = 0
    faces: List[FaceOut] = Field(default_factory=list)

    # Culling decision
    stack_id: Optional[int] = None
    stack_size: int = 1
    is_stack_key: bool = False
    ai_status: AIStatus = "pending"
    decision_reason: str = ""
    decision_details: Dict[str, object] = Field(default_factory=dict)

    # User overrides
    user_flag: UserFlag = "none"
    rating: int = 0
    color_label: ColorLabel = "none"


class AlbumSummary(BaseModel):
    id: int
    name: str
    folder_path: str
    created_at: str
    status: str  # scanning | analyzing | ready | error | cancelled
    total_photos: int
    analyzed_photos: int
    selected_count: int
    duplicate_count: int
    rejected_count: int
    stack_count: int
    settings: CullingSettings
    error_message: Optional[str] = None


class BatchUpdatePhotosRequest(BaseModel):
    # Same 200k ceiling as export: a filtered selection on a large
    # album can legitimately exceed 20k photos.
    photo_ids: List[int] = Field(max_length=200000)
    rating: Optional[int] = Field(None, ge=0, le=5)
    color_label: Optional[ColorLabel] = None
    user_flag: Optional[UserFlag] = None
    ai_status: Optional[AIStatus] = None


class RemoveAlbumPhotosRequest(BaseModel):
    photo_ids: List[int] = Field(min_length=1, max_length=200000)
    send_to_trash: bool = False


class PhotoCorrectionRequest(BaseModel):
    category_correction: Optional[SceneCategory] = None
    person_correction: Optional[bool] = None


class ExportRequest(BaseModel):
    mode: Literal["xmp_sidecar", "copy_selected", "move_selected"] = "xmp_sidecar"
    destination_folder: Optional[str] = None
    preserve_folder_structure: bool = False
    include_paired_raw: bool = True
    filter_scope: Literal["selected_or_picked", "rating_gte_1", "custom_ids", "all"] = "selected_or_picked"
    # Large albums: a filtered selection can legitimately exceed 20k photos.
    photo_ids: Optional[List[int]] = Field(None, max_length=200000)
    write_xmp_for_all: bool = True
