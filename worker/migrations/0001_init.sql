-- PastExam D1 (SQLite) Initial Schema & Seed Memes

PRAGMA foreign_keys = ON;

-- 1. Users
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  oauth_provider TEXT,
  oauth_sub TEXT,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  nickname TEXT,
  is_admin INTEGER NOT NULL DEFAULT 0,
  password_hash TEXT,
  is_local INTEGER NOT NULL DEFAULT 0,
  gemini_api_key TEXT,
  deleted_at TEXT,
  last_login TEXT,
  last_logout TEXT
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_name ON users(name);
CREATE INDEX IF NOT EXISTS idx_users_nickname ON users(nickname);
CREATE INDEX IF NOT EXISTS idx_users_oauth ON users(oauth_provider, oauth_sub);

-- 2. Courses
CREATE TABLE IF NOT EXISTS courses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_courses_name ON courses(name);
CREATE INDEX IF NOT EXISTS idx_courses_category_deleted ON courses(category, deleted_at);

-- 3. Archives
CREATE TABLE IF NOT EXISTS archives (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  academic_year INTEGER NOT NULL,
  archive_type TEXT NOT NULL,
  professor TEXT NOT NULL,
  has_answers INTEGER NOT NULL DEFAULT 0,
  download_count INTEGER NOT NULL DEFAULT 0,
  object_name TEXT NOT NULL,
  uploader_id INTEGER REFERENCES users(id),
  course_id INTEGER NOT NULL REFERENCES courses(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_archives_course_deleted ON archives(course_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_archives_professor ON archives(professor);

-- 4. Archive Discussion Messages
CREATE TABLE IF NOT EXISTS archive_discussion_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  archive_id INTEGER NOT NULL REFERENCES archives(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_discussion_archive_deleted_id ON archive_discussion_messages(archive_id, deleted_at, id);
CREATE INDEX IF NOT EXISTS idx_discussion_user ON archive_discussion_messages(user_id);

-- 5. Memes
CREATE TABLE IF NOT EXISTS memes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  content TEXT NOT NULL,
  language TEXT NOT NULL
);

-- 6. Notifications
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info',
  is_active INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT,
  starts_at TEXT,
  ends_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 7. Revoked Tokens (replaces Redis token blocklist)
CREATE TABLE IF NOT EXISTS revoked_tokens (
  token_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_revoked_tokens_expires ON revoked_tokens(expires_at);

-- 8. AI Exam Jobs (replaces Redis / ARQ)
CREATE TABLE IF NOT EXISTS ai_exam_jobs (
  task_id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  status TEXT NOT NULL,
  archive_ids TEXT NOT NULL,
  prompt TEXT,
  temperature REAL,
  result_json TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_ai_exam_jobs_user_status ON ai_exam_jobs(user_id, status);

-- 9. Lightweight Activity & Rate Limiting (replaces Redis)
CREATE TABLE IF NOT EXISTS user_activity (
  user_id INTEGER PRIMARY KEY,
  last_seen_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);

-- Seed Memes (24 memes from seed_data.yaml; no NCTU courses)
INSERT INTO memes (content, language) VALUES
('#!/bin/bash

# Finals Week
while true; do
  if [ "$(coffee_level)" -lt 50 ]; then
    echo "CRITICAL: Coffee low!"
    make_coffee
  fi
done', 'bash'),
('while (!coffee) {
  printf("Need more C0FF33\n");
  productivity--;
  stress++;
}', 'c'),
('# Python developers be like
import solution
from stackoverflow import code

def actual_work():
    pass  # TODO: Implement later', 'python'),
('try {
  life();
} catch (err) {
  coffee.drink();
  life.retry();
}', 'javascript'),
('/* CSS: The blessing and curse */
#submit-button {
  display: block;
  margin: 0 auto;
  position: relative !important;
  z-index: 999; /* Please work */
}', 'css'),
('// 99 bugs in the code
// Take one down, patch it around
// 127 bugs in the code', 'javascript'),
('def time_estimate(task):
    """Estimates completion time"""
    realistic = calculate_hours(task)
    return realistic * 3  # Developer''s constant', 'python'),
('if (brain.available()) {
  code.write();
} else {
  coffee.consume();
}', 'javascript'),
('class Student {
  constructor() {
    this.sleep = 0;
    this.stress = 100;
  }
}', 'javascript'),
('SELECT motivation
FROM student
WHERE deadline < CURRENT_DATE
AND hours_slept > 3
-- Returns empty set', 'sql'),
('const examTime = () => {
  panic();
  cram();
  return "Somehow passed";
};', 'javascript'),
('fn main() {
    let mut code_quality = 100;
    let deadline = true;

    if deadline {
        println!("Who needs clean code anyway?");
        code_quality -= 80;
    }
}', 'rust'),
('switch (mood) {
  case "happy":
    code.works();
    break;
  default: // 99% of the time
    code.breaks();
}', 'javascript'),
('class MyCat < Pet
  def initialize
    @helps_coding = false
  end

  def sit_on_keyboard
    puts "kjasdhIHDIhaoiy87yh" # Commit this
  end
end', 'ruby'),
('function sleep() {
  return new Promise((resolve) => {
    // Never resolves for CS students
  });
}', 'javascript'),
('<!-- Types of HTML elements -->
<div>What I wanted</div>
<div style="position:absolute;top:-500px;">
  What the designer wanted
</div>
<marquee>What the client asked for</marquee>', 'html'),
('#include <iostream>

void debugCode() {
  std::cout << "This should work..." << std::endl;
  std::cout << "WHY doesn''t it work?" << std::endl;
  std::cout << "Oh, semicolon missing" << std::endl;
}', 'cpp'),
('<?php
// The official debugging technique
@$result = dangerous_function();
echo $result ?? "It broke again!";
// Add more @ symbols until it works
?>', 'php'),
('// Types of errors:
// 1. Syntax errors
// 2. Logic errors
// 3. "It worked on my machine" errors', 'javascript'),
('fun main() {
    val states = listOf("It works!", "It doesn''t work", "WHY doesn''t it work??")
    println("Current: ${states.random()}")
}', 'kotlin'),
('// Found in production code:
// Dear future me,
// I am sorry.
// Sincerely, past me.', 'javascript'),
('let motivation = new Promise((resolve) => {
  setTimeout(resolve, Infinity);
  // Pending since 2020
});', 'javascript'),
('-- SQL: Debugging in production
BEGIN TRANSACTION;
UPDATE users SET admin = TRUE;
-- TODO: Add WHERE clause
-- ...forgot to add it
COMMIT;', 'sql'),
('function estimateProjectTime(hours) {
  return hours * 3; // The developer''s constant
}', 'javascript');
