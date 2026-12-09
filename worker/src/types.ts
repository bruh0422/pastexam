export const COURSE_CATEGORIES = [
  'freshman',
  'sophomore',
  'junior',
  'senior',
  'graduate',
  'interdisciplinary',
  'general',
] as const;

export type CourseCategory = (typeof COURSE_CATEGORIES)[number];

export const ARCHIVE_TYPES = ['quiz', 'midterm', 'final', 'homework', 'material', 'other'] as const;
export type ArchiveType = (typeof ARCHIVE_TYPES)[number];

export const CATEGORY_SEVERITIES = [
  'info',
  'success',
  'warning',
  'danger',
  'contrast',
  'secondary',
] as const;
export type CategorySeverity = (typeof CATEGORY_SEVERITIES)[number];

export const NOTIFICATION_SEVERITIES = ['info', 'danger'] as const;
export type NotificationSeverity = (typeof NOTIFICATION_SEVERITIES)[number];

export interface Env {
  DB: D1Database;
  BUCKET: R2Bucket;
  ASSETS?: Fetcher;
  SECRET_KEY: string;
  DEFAULT_ADMIN_NAME?: string;
  DEFAULT_ADMIN_EMAIL?: string;
  DEFAULT_ADMIN_PASSWORD?: string;
  FIREBASE_PROJECT_ID?: string;
  ALLOWED_EMAIL_DOMAINS?: string;
  GEMINI_MODEL?: string;
  ACCESS_TOKEN_EXPIRE_MINUTES?: string;
}

export interface JwtPayload {
  uid: number;
  email: string;
  name: string;
  is_admin: boolean;
  exp: number;
}

export interface UserRow {
  id: number;
  oauth_provider: string | null;
  oauth_sub: string | null;
  email: string;
  name: string;
  nickname: string | null;
  is_admin: number;
  password_hash: string | null;
  is_local: number;
  gemini_api_key: string | null;
  deleted_at: string | null;
  last_login: string | null;
  last_logout: string | null;
}

export interface UserRead {
  id: number;
  email: string;
  name: string;
  nickname: string;
  is_admin: boolean;
  is_local: boolean;
  last_login: string | null;
  suspended_at: string | null;
}

export interface CourseCategoryRow {
  key: string;
  name: string;
  tag: string;
  icon: string;
  severity: string;
  sort_order: number;
}

export interface ArchiveTypeRow {
  key: string;
  name: string;
  severity: string;
  sort_order: number;
}

export interface CourseRow {
  id: number;
  name: string;
  category: string;
  deleted_at: string | null;
}

export interface ArchiveRow {
  id: number;
  name: string;
  academic_year: number;
  archive_type: string;
  professor: string;
  has_answers: number;
  download_count: number;
  object_name: string;
  uploader_id: number | null;
  course_id: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface NotificationRow {
  id: number;
  title: string;
  body: string;
  severity: NotificationSeverity;
  is_active: number;
  deleted_at: string | null;
  starts_at: string | null;
  ends_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DiscussionMessageRow {
  id: number;
  archive_id: number;
  user_id: number;
  content: string;
  created_at: string;
  deleted_at: string | null;
  user_name?: string;
  user_nickname?: string | null;
}

export interface CourseMessageRow {
  id: number;
  course_id: number;
  user_id: number;
  title: string | null;
  content: string;
  is_pinned: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  user_name?: string;
  user_nickname?: string | null;
}

export interface AiExamJobRow {
  task_id: string;
  user_id: number;
  status: string;
  archive_ids: string;
  prompt: string | null;
  temperature: number | null;
  result_json: string | null;
  error: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface AppVariables {
  user: UserRow;
  token: string;
  jwtPayload: JwtPayload;
}

export type AppBindings = {
  Bindings: Env;
  Variables: AppVariables;
};
