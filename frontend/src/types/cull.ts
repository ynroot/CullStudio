export type CullingMode = "automated" | "ai_assisted" | "manual";
export type SessionProfile =
  | "auto"
  | "portrait"
  | "wedding_event"
  | "landscape"
  | "sports_action"
  | "product";
export type SceneCategory = Exclude<SessionProfile, "auto">;
export type Aggressiveness = "conservative" | "balanced" | "aggressive";
export type AIStatus =
  | "pending"
  | "selected"
  | "duplicate"
  | "blurry"
  | "closed_eyes"
  | "bad_exposure"
  | "accidental";
export type AISuggestion = Exclude<AIStatus, "pending">;
export type UserFlag = "none" | "pick" | "reject";
export type ColorLabel = "none" | "red" | "yellow" | "green" | "blue" | "purple";
export type ViewMode = "grid" | "loupe" | "compare";
export type SortField = "capture" | "score" | "sharpness" | "name";
export const MAX_COMPARE_PHOTOS = 10;
export const REJECTED_AI_STATUSES: AIStatus[] = [
  "duplicate",
  "blurry",
  "closed_eyes",
  "bad_exposure",
  "accidental",
];

export interface CullingSettings {
  culling_mode: CullingMode;
  session_profile: SessionProfile;
  aggressiveness: Aggressiveness;
  duplicate_similarity_threshold: number;
  duplicate_time_window_sec: number;
  closed_eyes_tolerance: number;
  sharpness_min_threshold: number;
  eye_sharpness_threshold: number;
  require_detected_eyes: boolean;
  max_keepers_per_stack: number;
  keep_singletons_even_if_soft: boolean;
  exposure_reject_threshold: number;
  group_raw_jpeg_pairs: boolean;
}

export interface FaceInfo {
  id: number;
  face_index: number;
  bbox_norm: [number, number, number, number];
  crop_url: string | null;
  left_eye_crop_url: string | null;
  right_eye_crop_url: string | null;
  blink_left: number;
  blink_right: number;
  eyes_closed: boolean;
  smile_score: number;
  jaw_open: number;
  eye_sharpness: number;
  face_sharpness: number;
  face_exposure: number;
}

export interface Photo {
  id: number;
  album_id: number;
  file_path: string;
  paired_raw_path: string | null;
  file_name: string;
  extension: string;
  is_raw: boolean;
  width: number;
  height: number;
  thumb_url: string | null;
  preview_url: string | null;
  captured_at: string | null;
  captured_ts: number;
  camera_model: string;
  lens_model: string;
  iso: number | null;
  aperture: number | null;
  shutter_speed: string;
  focal_length: number | null;

  analyzed: boolean;
  detected_category: string;
  detected_category_confidence: number;
  category_correction: SceneCategory | null;
  person_correction: boolean | null;
  learned_category: SceneCategory | null;
  learned_category_similarity: number | null;
  learned_person: boolean | null;
  learned_person_similarity: number | null;
  overall_score: number;
  global_sharpness: number;
  subject_sharpness: number;
  eye_sharpness: number;
  eyes_open_score: number;
  expression_score: number;
  exposure_score: number;
  composition_score: number;
  motion_blur_ratio: number;
  clipped_highlights_pct: number;
  crushed_shadows_pct: number;
  has_closed_eyes: boolean;
  has_person: boolean;
  person_sharpness: number | null;
  face_count: number;
  faces: FaceInfo[];

  stack_id: number | null;
  stack_size: number;
  is_stack_key: boolean;
  ai_status: AIStatus;
  decision_reason: string;
  decision_details: Record<string, unknown>;

  user_flag: UserFlag;
  rating: number;
  color_label: ColorLabel;
}

export const isRejectedPhoto = (
  photo: Pick<Photo, "ai_status" | "user_flag">
): boolean => photo.user_flag === "reject" || REJECTED_AI_STATUSES.includes(photo.ai_status);

export interface AlbumSummary {
  id: number;
  name: string;
  folder_path: string;
  created_at: string;
  status: "scanning" | "analyzing" | "ready" | "error" | "cancelled";
  total_photos: number;
  analyzed_photos: number;
  selected_count: number;
  duplicate_count: number;
  rejected_count: number;
  stack_count: number;
  settings: CullingSettings;
  error_message: string | null;
}

export interface FilterState {
  statusFilter: "all" | AIStatus | "rejected_any";
  flagFilter: "all" | UserFlag;
  ratingFilter: number;
  colorFilter: "all" | ColorLabel;
  categoryFilter: string;
  lensFilter: string;
  cameraFilter: string;
  isoFilter: string;
  apertureFilter: string;
  shutterFilter: string;
  focalFilter: string;
  onlyWithFaces: boolean;
  searchQuery: string;
  sortBy: SortField;
}

export interface AIHealth {
  ok: boolean;
  ai: {
    mps_available: boolean;
    face_landmarker_cached: boolean;
    clip_loaded: boolean;
    clip_error?: string | null;
    clip_model: string;
  };
}

export interface FolderInspection {
  exists: boolean;
  is_dir: boolean;
  resolved_path: string;
  folder_name: string;
  total_photos: number;
  top_level_photos: number;
  raw_count: number;
  standard_count: number;
  selected_count: number;
  message: string;
}

export interface FolderEntry {
  name: string;
  path: string;
  photo_count: number;
}

export interface FolderBrowseResult {
  current_path: string;
  parent_path: string | null;
  quick_roots: FolderEntry[];
  directories: FolderEntry[];
}

export const DEFAULT_SETTINGS: CullingSettings = {
  culling_mode: "automated",
  session_profile: "auto",
  aggressiveness: "balanced",
  duplicate_similarity_threshold: 0.86,
  duplicate_time_window_sec: 12.0,
  closed_eyes_tolerance: 0.48,
  sharpness_min_threshold: 40.0,
  eye_sharpness_threshold: 40.0,
  require_detected_eyes: false,
  max_keepers_per_stack: 1,
  keep_singletons_even_if_soft: false,
  exposure_reject_threshold: 25.0,
  group_raw_jpeg_pairs: true,
};

export const SCENE_CATEGORIES: SceneCategory[] = [
  "portrait",
  "wedding_event",
  "landscape",
  "sports_action",
  "product",
];

export const isSceneCategory = (value: string): value is SceneCategory =>
  SCENE_CATEGORIES.some((category) => category === value);

export const AGGRESSIVENESS_PRESETS: Record<Aggressiveness, Partial<CullingSettings>> = {
  conservative: {
    duplicate_similarity_threshold: 0.91,
    duplicate_time_window_sec: 8.0,
    closed_eyes_tolerance: 0.68,
    sharpness_min_threshold: 28.0,
    eye_sharpness_threshold: 28.0,
    max_keepers_per_stack: 2,
    keep_singletons_even_if_soft: true,
    exposure_reject_threshold: 15.0,
  },
  balanced: {
    duplicate_similarity_threshold: 0.86,
    duplicate_time_window_sec: 12.0,
    closed_eyes_tolerance: 0.48,
    sharpness_min_threshold: 40.0,
    eye_sharpness_threshold: 40.0,
    max_keepers_per_stack: 1,
    keep_singletons_even_if_soft: false,
    exposure_reject_threshold: 25.0,
  },
  aggressive: {
    duplicate_similarity_threshold: 0.80,
    duplicate_time_window_sec: 18.0,
    closed_eyes_tolerance: 0.35,
    sharpness_min_threshold: 52.0,
    eye_sharpness_threshold: 52.0,
    max_keepers_per_stack: 1,
    keep_singletons_even_if_soft: false,
    exposure_reject_threshold: 35.0,
  },
};

export const STATUS_META: Record<
  AIStatus,
  { label: string; color: string; bg: string; border: string; dot: string }
> = {
  selected: {
    label: "Selecionada",
    color: "text-emerald-300",
    bg: "bg-emerald-500/15",
    border: "border-emerald-500/50",
    dot: "bg-emerald-400",
  },
  duplicate: {
    label: "Duplicado",
    color: "text-amber-300",
    bg: "bg-amber-500/15",
    border: "border-amber-500/40",
    dot: "bg-amber-400",
  },
  blurry: {
    label: "Desfocada",
    color: "text-rose-300",
    bg: "bg-rose-500/15",
    border: "border-rose-500/40",
    dot: "bg-rose-400",
  },
  closed_eyes: {
    label: "Olhos Fechados",
    color: "text-orange-300",
    bg: "bg-orange-500/15",
    border: "border-orange-500/40",
    dot: "bg-orange-400",
  },
  bad_exposure: {
    label: "Má Exposição",
    color: "text-fuchsia-300",
    bg: "bg-fuchsia-500/15",
    border: "border-fuchsia-500/40",
    dot: "bg-fuchsia-400",
  },
  accidental: {
    label: "Acidental",
    color: "text-red-300",
    bg: "bg-red-500/15",
    border: "border-red-500/40",
    dot: "bg-red-500",
  },
  pending: {
    label: "A analisar",
    color: "text-zinc-300",
    bg: "bg-zinc-700/30",
    border: "border-zinc-600/40",
    dot: "bg-zinc-400",
  },
};

export const isAISuggestion = (value: unknown): value is AISuggestion =>
  typeof value === "string" &&
  ["selected", "duplicate", "blurry", "closed_eyes", "bad_exposure", "accidental"].includes(value);

export const getStatusLabel = (status: AIStatus, analyzed: boolean): string =>
  status === "pending" && analyzed ? "A rever" : STATUS_META[status].label;

export const COLOR_DOT_CLASS: Record<ColorLabel, string> = {
  none: "bg-transparent border border-zinc-600",
  red: "bg-red-500",
  yellow: "bg-amber-400",
  green: "bg-emerald-500",
  blue: "bg-sky-500",
  purple: "bg-purple-500",
};

declare global {
  interface Window {
    cullAPI?: {
      isElectron: boolean;
      getBackendUrl: () => Promise<string>;
      getBackendToken: () => Promise<string | null>;
      getAppInfo: () => Promise<{
        name: string;
        version: string;
        platform: string;
        arch: string;
        dataDir: string;
        cacheDir: string;
      }>;
      setStartAtLogin: (enabled: boolean) => Promise<boolean>;
      clearCache: () => Promise<boolean>;
      openDataFolder: () => Promise<boolean>;
      onOpenPreferences: (callback: () => void) => () => void;
      selectFolder: (title?: string) => Promise<string | null>;
      selectPhotos: (title?: string) => Promise<string[] | null>;
      resolvePaths: (paths: string[]) => Promise<{
        folderPath: string;
        selectedFiles: string[];
        isFileSelection: boolean;
      } | null>;
      getPathForFile: (file: File) => string;
      revealInFinder: (targetPath: string) => Promise<void>;
      openInExternalApp: (
        appName: string,
        paths: string[]
      ) => Promise<{ ok: boolean; error?: string }>;
    };
  }
}
