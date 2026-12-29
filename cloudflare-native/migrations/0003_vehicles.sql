-- Vehicle reservations use their own tables, separate from payroll records.
CREATE TABLE IF NOT EXISTS vehicle_settings (
 company_id TEXT PRIMARY KEY, calendar_id TEXT NOT NULL, vehicles_json TEXT NOT NULL CHECK(json_valid(vehicles_json)),
 revision INTEGER NOT NULL DEFAULT 1, updated_by TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS vehicle_bookings (
 id TEXT PRIMARY KEY, company_id TEXT NOT NULL, user_id TEXT NOT NULL, created_by TEXT NOT NULL,
 vehicle_id TEXT NOT NULL, vehicle_name TEXT NOT NULL, calendar_id TEXT NOT NULL, event_id TEXT NOT NULL,
 start_ms INTEGER NOT NULL, end_ms INTEGER NOT NULL CHECK(end_ms>start_ms), purpose TEXT NOT NULL,
 request_hash TEXT NOT NULL, status TEXT NOT NULL, error TEXT NOT NULL DEFAULT '',
 lease_until INTEGER NOT NULL DEFAULT 0, google_attempted INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS vehicle_booking_overlap ON vehicle_bookings(company_id,vehicle_id,status,start_ms,end_ms);
