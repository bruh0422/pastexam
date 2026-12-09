-- Dynamic Course Categories Table + Default Seed Categories

CREATE TABLE IF NOT EXISTS course_categories (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tag TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT 'pi pi-fw pi-book',
  severity TEXT NOT NULL DEFAULT 'secondary',
  sort_order INTEGER NOT NULL DEFAULT 0
);

INSERT OR IGNORE INTO course_categories (key, name, tag, icon, severity, sort_order) VALUES
  ('freshman', '大一課程', '大一', 'pi pi-fw pi-book', 'info', 1),
  ('sophomore', '大二課程', '大二', 'pi pi-fw pi-book', 'success', 2),
  ('junior', '大三課程', '大三', 'pi pi-fw pi-book', 'warning', 3),
  ('senior', '大四課程', '大四', 'pi pi-fw pi-book', 'danger', 4),
  ('graduate', '研究所課程', '研究所', 'pi pi-fw pi-graduation-cap', 'contrast', 5),
  ('interdisciplinary', '跨領域課程', '跨領域', 'pi pi-fw pi-globe', 'secondary', 6),
  ('general', '通識課程', '通識', 'pi pi-fw pi-lightbulb', 'secondary', 7);
