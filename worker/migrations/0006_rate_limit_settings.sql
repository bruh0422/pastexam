CREATE TABLE IF NOT EXISTS rate_limit_settings (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  description TEXT NOT NULL,
  max_requests INTEGER NOT NULL,
  window_seconds INTEGER NOT NULL,
  admin_exempt INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO rate_limit_settings (key, label, description, max_requests, window_seconds, admin_exempt) VALUES
  ('upload', '上傳考古題', '一般使用者上傳考古題檔案的頻率上限', 30, 3600, 1),
  ('login', '帳密登入失敗', '帳號密碼登入連續失敗的鎖定上限', 10, 900, 0),
  ('discussion', '考古題討論區留言', '使用者在考古題討論區發送訊息的頻率上限', 10, 60, 0),
  ('course_message', '課程留言板發文', '使用者在課程留言板張貼留言的頻率上限', 10, 60, 1);
