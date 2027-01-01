-- The demo is public, so the assistant has a daily limit to cap its cost.
CREATE TABLE questions_per_day (day TEXT PRIMARY KEY, count INTEGER NOT NULL);
