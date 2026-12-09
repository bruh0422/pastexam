-- Dynamic Archive Types Table + Default Seed Types (with 'homework')

CREATE TABLE IF NOT EXISTS archive_types (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'secondary',
  sort_order INTEGER NOT NULL DEFAULT 0
);

INSERT OR IGNORE INTO archive_types (key, name, severity, sort_order) VALUES
  ('midterm', '期中考', 'secondary', 1),
  ('final', '期末考', 'secondary', 2),
  ('quiz', '小考', 'secondary', 3),
  ('homework', '作業', 'warning', 4),
  ('material', '教材', 'info', 5),
  ('other', '其他', 'secondary', 6);
