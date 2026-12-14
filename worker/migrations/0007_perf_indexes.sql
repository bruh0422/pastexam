-- Performance indexes for hot D1 read/write queries

-- Users: active user counts & default admin pagination sort, plus case-insensitive email lookup
CREATE INDEX IF NOT EXISTS idx_users_deleted_admin_name
  ON users(deleted_at, is_admin DESC, name ASC);
CREATE INDEX IF NOT EXISTS idx_users_lower_email
  ON users(lower(email));

-- Courses: covering indexes for GET /api/courses (ORDER BY name) & admin listing / duplicate checks
CREATE INDEX IF NOT EXISTS idx_courses_deleted_name
  ON courses(deleted_at, name, category);
CREATE INDEX IF NOT EXISTS idx_courses_category_deleted_name
  ON courses(category, deleted_at, name);

-- Archives: eliminate temp B-tree sort on GET /api/courses/:id/archives, speed up type checks & statistics
CREATE INDEX IF NOT EXISTS idx_archives_course_deleted_created
  ON archives(course_id, deleted_at, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_archives_type_deleted
  ON archives(archive_type, deleted_at);
CREATE INDEX IF NOT EXISTS idx_archives_deleted_course_downloads
  ON archives(deleted_at, course_id, download_count);

-- Notifications: eliminate full table scan + sort on active & admin listings
CREATE INDEX IF NOT EXISTS idx_notifications_deleted_active_updated
  ON notifications(deleted_at, is_active, updated_at DESC);

-- User Activity: index range scans for onlineUsers & activeToday in /api/statistics
CREATE INDEX IF NOT EXISTS idx_user_activity_last_seen
  ON user_activity(last_seen_at);
