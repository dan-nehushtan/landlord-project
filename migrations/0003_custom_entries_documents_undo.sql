-- Issues a manager names themselves (type "other"). Level 1 cannot wait,
-- level 2 is a major repair, empty is an everyday repair.
ALTER TABLE issues ADD COLUMN custom_label TEXT;
ALTER TABLE issues ADD COLUMN custom_level INTEGER CHECK (custom_level IN (1, 2));

-- Adds the yearly smoke alarm check, and remembers the old date so a renewal
-- recorded by mistake can be undone. Only sample data exists, so start afresh.
DROP TABLE certificates;
CREATE TABLE certificates (
  id INTEGER PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES properties(id),
  type TEXT NOT NULL CHECK (type IN ('gas', 'alarms', 'electrical', 'epc')),
  expires_on TEXT NOT NULL,
  previous_expires_on TEXT,
  UNIQUE (property_id, type)
);

-- What each tenant needs to sign. A record of signatures, not the files.
CREATE TABLE documents (
  id INTEGER PRIMARY KEY,
  tenancy_id INTEGER NOT NULL REFERENCES tenancies(id),
  name TEXT NOT NULL,
  signed_on TEXT
);
