-- Only facts are stored. Pin colours, money at stake, list order and totals
-- are always worked out from these rows in src/rules.js.
-- Money is in whole pence. Dates are London calendar days (YYYY-MM-DD).

CREATE TABLE properties (
  id INTEGER PRIMARY KEY,
  address TEXT NOT NULL,
  area TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  rent_pence INTEGER NOT NULL CHECK (rent_pence > 0)
);

CREATE TABLE tenancies (
  id INTEGER PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES properties(id),
  tenant_name TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT -- empty while the tenant still lives there
);
-- A home can have only one current tenancy.
CREATE UNIQUE INDEX one_current_tenancy ON tenancies(property_id) WHERE end_date IS NULL;

CREATE TABLE rent_charges (
  id INTEGER PRIMARY KEY,
  tenancy_id INTEGER NOT NULL REFERENCES tenancies(id),
  due_date TEXT NOT NULL,
  amount_pence INTEGER NOT NULL CHECK (amount_pence > 0),
  paid_date TEXT,
  UNIQUE (tenancy_id, due_date)
);

CREATE TABLE issues (
  id INTEGER PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES properties(id),
  type TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'reported'
    CHECK (status IN ('reported', 'quoted', 'approved', 'fixed')),
  quote_pence INTEGER CHECK (quote_pence > 0),
  approval_reason TEXT CHECK (approval_reason IN ('owner', 'under_limit', 'urgent')),
  reported_at TEXT NOT NULL, -- full timestamps, so "oldest first" is exact
  quoted_at TEXT,
  approved_at TEXT,
  fixed_at TEXT
);
CREATE INDEX issues_by_property ON issues(property_id);
