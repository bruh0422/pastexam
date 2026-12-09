-- Course-level message board (supports Drive-style .txt notes & course tips)

CREATE TABLE IF NOT EXISTS course_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id INTEGER NOT NULL REFERENCES courses(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  title TEXT,
  content TEXT NOT NULL,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_course_messages_course_deleted
  ON course_messages(course_id, deleted_at, is_pinned, id);
CREATE INDEX IF NOT EXISTS idx_course_messages_user ON course_messages(user_id);
