// Invented sample data: made-up streets and tenants in real London areas.
// Dates are counted back from the moment of the reset, so the demo is always fresh.
import { londonDate } from "./rules.js";

// late: days overdue for each unpaid charge. empty: days since the tenant left.
const HOMES = [
  ["14 Larkfield Terrace", "Hackney, E8", 51.5465, -0.0585, 1950, "Priya Ramanathan", { issues: [["no_heating", "Boiler will not fire up", 2, "approved", 640, "urgent"]] }],
  ["Flat 3, 27 Osprey Wharf", "Deptford, SE8", 51.4801, -0.0268, 1600, "Callum Brightwell", { issues: [["alarm", "Hallway smoke alarm is dead", 1, "reported"]] }],
  ["8 Marlow Crescent", "Walthamstow, E17", 51.5862, -0.0204, 1750, "Ines Carvalho", { late: [9] }],
  ["41 Tansy Road", "Brixton, SW2", 51.4562, -0.1198, 2100, "Hugo Fennimore", { empty: 34 }],
  ["Flat 12, Copperbeech Court", "Lewisham, SE13", 51.4594, -0.0102, 1450, "Yusuf Demirel", { late: [1] }],
  ["2 Juniper Mews", "Camden, NW1", 51.5388, -0.1426, 2400, "Saskia Vandermeer", { issues: [["repair", "Shower screen cracked", 6, "quoted", 780]] }],
  ["63 Pemberley Rise", "Wembley, HA9", 51.5586, -0.2801, 1650, "Nikhil Chowdhury", { issues: [["repair", "Kitchen tap dripping", 3, "reported"]] }],
  ["19 Saddler's Walk", "Ealing, W5", 51.5138, -0.3017, 2050, "Moira Tullock", { issues: [["repair", "Bedroom window handle loose", 5, "approved", 180, "under_limit"]] }],
  ["Flat 7, Ashgrove House", "Tottenham, N17", 51.5969, -0.0682, 1500, "Dele Akinwale", { empty: 12, issues: [["repair", "Repaint and replace carpet", 8, "quoted", 320]] }],
  ["30 Cinder Lane", "Woolwich, SE18", 51.4896, 0.0689, 1350, "Tomasz Wilk", { late: [38, 8] }],
  ["5 Harrowgate Close", "Croydon, CR0", 51.3742, -0.0975, 1400, "Bethan Pryce", { issues: [["serious_leak", "Water coming through kitchen ceiling", 4, "approved", 420, "urgent"]] }],
  ["77 Milliner Street", "Islington, N1", 51.5384, -0.0992, 2300, "Oscar Lindqvist", {}],
  ["Flat 2, 11 Quill Yard", "Bermondsey, SE1", 51.4985, -0.0771, 2200, "Amara Okonjo", {}],
  ["16 Foxglove Avenue", "Stratford, E15", 51.5411, 0.0031, 1800, "Leon Castellan", { issues: [["repair", "Extractor fan replaced", 21, "fixed", 95, "under_limit"]] }],
  ["52 Bellwether Road", "Tooting, SW17", 51.4279, -0.1676, 1850, "Grace Holloway", {}],
  ["9 Thimble Court", "Fulham, SW6", 51.4769, -0.2012, 2450, "Rafael Montoya", {}],
  ["Flat 21, Kestrel Point", "Canary Wharf, E14", 51.5036, -0.0187, 2350, "Mei-Lin Zhao", {}],
  ["38 Orchard Bank", "Finchley, N3", 51.6008, -0.1925, 1900, "Joel Abramov", {}],
  ["4 Windlass Row", "Greenwich, SE10", 51.4822, 0.0042, 1950, "Freya Sorensen", {}],
  ["25 Pinder Gardens", "Hammersmith, W6", 51.4931, -0.2296, 2150, "Kwame Asante", {}],
];

export function resetDemo(db, now = Date.now()) {
  const timestamp = (daysAgo) => new Date(now - daysAgo * 86_400_000).toISOString();
  const day = (daysAgo) => londonDate(timestamp(daysAgo));
  const insert = (table, row) =>
    db
      .prepare(`INSERT INTO ${table} (${Object.keys(row)}) VALUES (${Object.keys(row).map(() => "?")})`)
      .bind(...Object.values(row));

  const statements = ["issues", "rent_charges", "tenancies", "properties"].map((t) => db.prepare(`DELETE FROM ${t}`));

  HOMES.forEach(([address, area, lat, lng, rent, tenant, { late = [], empty = null, issues = [] }], index) => {
    const id = index + 1;
    const rent_pence = rent * 100;
    statements.push(insert("properties", { id, address, area, lat, lng, rent_pence }));
    statements.push(
      insert("tenancies", {
        id,
        property_id: id,
        tenant_name: tenant,
        start_date: day(300 + id * 11),
        end_date: empty === null ? null : day(empty),
      }),
    );
    // One paid month of history, then any unpaid months.
    statements.push(
      insert("rent_charges", { tenancy_id: id, due_date: day(70), amount_pence: rent_pence, paid_date: day(70) }),
    );
    for (const daysLate of late) {
      statements.push(insert("rent_charges", { tenancy_id: id, due_date: day(daysLate), amount_pence: rent_pence, paid_date: null }));
    }
    for (const [type, description, daysAgo, status, quote = null, approval_reason = null] of issues) {
      const at = timestamp(daysAgo);
      statements.push(
        insert("issues", {
          property_id: id,
          type,
          description,
          status,
          quote_pence: quote && quote * 100,
          approval_reason,
          reported_at: at,
          quoted_at: quote && at,
          approved_at: approval_reason && at,
          fixed_at: status === "fixed" ? at : null,
        }),
      );
    }
  });

  return db.batch(statements); // one transaction: a reset fully happens or not at all
}
