-- Replace legacy 7-category defaults with 10 semester/graduate/elective categories
-- Any legacy category key still referenced by active courses is preserved.

DELETE FROM course_categories
WHERE key IN ('freshman', 'sophomore', 'junior', 'senior', 'interdisciplinary', 'general')
  AND NOT EXISTS (
    SELECT 1
    FROM courses
    WHERE courses.category = course_categories.key
      AND courses.deleted_at IS NULL
  );

INSERT INTO course_categories (key, name, tag, icon, severity, sort_order) VALUES
  ('freshman_fall', '大一上', '大一上', 'pi pi-fw pi-book', 'info', 1),
  ('freshman_spring', '大一下', '大一下', 'pi pi-fw pi-book', 'info', 2),
  ('sophomore_fall', '大二上', '大二上', 'pi pi-fw pi-book', 'success', 3),
  ('sophomore_spring', '大二下', '大二下', 'pi pi-fw pi-book', 'success', 4),
  ('junior_fall', '大三上', '大三上', 'pi pi-fw pi-book', 'warning', 5),
  ('junior_spring', '大三下', '大三下', 'pi pi-fw pi-book', 'warning', 6),
  ('senior_fall', '大四上', '大四上', 'pi pi-fw pi-book', 'danger', 7),
  ('senior_spring', '大四下', '大四下', 'pi pi-fw pi-book', 'danger', 8),
  ('graduate', '碩班', '碩班', 'pi pi-fw pi-graduation-cap', 'contrast', 9),
  ('elective', '選修', '選修', 'pi pi-fw pi-bookmark', 'secondary', 10)
ON CONFLICT(key) DO UPDATE SET
  name = excluded.name,
  tag = excluded.tag,
  icon = excluded.icon,
  severity = excluded.severity,
  sort_order = excluded.sort_order;
