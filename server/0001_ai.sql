CREATE TABLE ai_profiles (
  viewer TEXT PRIMARY KEY,
  revision TEXT NOT NULL,
  ciphertext TEXT NOT NULL,
  day TEXT NOT NULL DEFAULT '',
  used INTEGER NOT NULL DEFAULT 0
);
