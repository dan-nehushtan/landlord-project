CREATE TABLE certificates (
  id INTEGER PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES properties(id),
  type TEXT NOT NULL CHECK (type IN ('gas', 'electrical', 'epc')),
  expires_on TEXT NOT NULL,
  UNIQUE (property_id, type)
);

-- Set on a finished tenancy once keys are back and the home is clean.
-- A tenancy whose start_date is in the future is an agreed move-in.
ALTER TABLE tenancies ADD COLUMN handover_done_on TEXT;

-- Spare parts in the storage area. issue_type links a part to the problem it fixes.
CREATE TABLE stock (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity >= 0),
  minimum INTEGER NOT NULL,
  issue_type TEXT
);
