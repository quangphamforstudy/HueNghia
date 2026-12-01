-- C29: thời lượng ước tính của chuyến (trang khách). C30: thông báo tuyển dụng.
ALTER TABLE trips ADD COLUMN duration_min INTEGER;
ALTER TABLE trips ADD CONSTRAINT trips_duration_chk CHECK (duration_min IS NULL OR (duration_min > 0 AND duration_min <= 7200));

CREATE TABLE recruitment_posts (
  id         TEXT PRIMARY KEY,
  title      VARCHAR(200) NOT NULL,
  category   TEXT NOT NULL,
  excerpt    VARCHAR(300) NOT NULL DEFAULT '',
  content    TEXT NOT NULL DEFAULT '',
  image      TEXT NOT NULL DEFAULT '',
  date       DATE NOT NULL,
  status     TEXT NOT NULL DEFAULT 'active',
  featured   BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE recruitment_posts ADD CONSTRAINT recruitment_posts_category_chk CHECK (category IN ('office', 'driver'));
ALTER TABLE recruitment_posts ADD CONSTRAINT recruitment_posts_status_chk CHECK (status IN ('active', 'hidden'));
CREATE INDEX recruitment_posts_list_idx ON recruitment_posts (status, category, date DESC);
