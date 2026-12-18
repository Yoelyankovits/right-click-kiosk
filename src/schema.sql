-- Right Click Kiosk – database schema (works on Cloudflare D1 and SQLite)

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fname TEXT, lname TEXT,
  email TEXT UNIQUE,
  password_hash TEXT,
  role TEXT DEFAULT 'staff',          -- admin / staff
  location_id INTEGER,
  active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS auth_tokens (
  token TEXT PRIMARY KEY,
  user_id INTEGER,
  expires_at TEXT
);

CREATE TABLE IF NOT EXISTS locations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT, address TEXT, city TEXT,
  tax_rate REAL DEFAULT 14.975,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS rooms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  location_id INTEGER,
  name TEXT,
  sort INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS kiosk_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT,
  device_kind TEXT DEFAULT 'windows', -- windows / android
  price_per_min REAL DEFAULT 1,       -- credits per minute
  min_charge_min INTEGER DEFAULT 0,   -- minimum minutes charged per session
  sort INTEGER DEFAULT 0,
  active INTEGER DEFAULT 1
);

CREATE TABLE IF NOT EXISTS printers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  location_id INTEGER,
  name TEXT,                 -- nice name the customer sees
  windows_name TEXT,         -- name of the printer in Windows
  has_color INTEGER DEFAULT 0,
  bw_credits REAL DEFAULT 0.25,
  color_credits REAL DEFAULT 1,
  active INTEGER DEFAULT 1,
  sort INTEGER DEFAULT 0
);

-- optional price per kiosk type per printer (overrides printer defaults)
CREATE TABLE IF NOT EXISTS type_printer_prices (
  type_id INTEGER,
  printer_id INTEGER,
  bw_credits REAL,
  color_credits REAL,
  PRIMARY KEY (type_id, printer_id)
);

CREATE TABLE IF NOT EXISTS filter_levels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT, description TEXT,
  provider TEXT,             -- Netfree / Techloq / Geder / Meshimer / other
  config TEXT,               -- free text / settings for the provider
  is_default INTEGER DEFAULT 0,
  visible INTEGER DEFAULT 1,
  sort INTEGER DEFAULT 0
);

-- open hours profiles; hours = JSON {"0":[["09:00","22:00"]], ... } 0=Sunday
CREATE TABLE IF NOT EXISTS schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT,
  hours TEXT
);

CREATE TABLE IF NOT EXISTS kiosks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT,
  location_id INTEGER,
  room_id INTEGER,
  type_id INTEGER,
  filter_level_id INTEGER,
  schedule_id INTEGER,
  device_key TEXT UNIQUE,
  app_version TEXT,
  last_seen TEXT,
  auto_logout_min INTEGER DEFAULT 0,     -- 0 = no limit per session
  idle_logout_min INTEGER DEFAULT 15,
  restart_mode TEXT DEFAULT 'daily',     -- off / daily / weekly
  restart_day INTEGER DEFAULT 0,
  restart_time TEXT DEFAULT '03:00',
  allow_register INTEGER DEFAULT 1,
  cleanup_on_logout INTEGER DEFAULT 1,
  pending_command TEXT,                  -- logout / restart / message:...
  active INTEGER DEFAULT 1,
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS kiosk_printers (
  kiosk_id INTEGER,
  printer_id INTEGER,
  PRIMARY KEY (kiosk_id, printer_id)
);

CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fname TEXT, lname TEXT,
  email TEXT, phone TEXT,
  address TEXT, address2 TEXT, city TEXT, state TEXT, zip TEXT, country TEXT DEFAULT 'Canada',
  password_hash TEXT,
  phone_verified INTEGER DEFAULT 0,
  tax_exempt INTEGER DEFAULT 0,
  active INTEGER DEFAULT 1,
  kiosk_access INTEGER DEFAULT 1,
  favorite INTEGER DEFAULT 0,
  flagged INTEGER DEFAULT 0,
  filter_level_id INTEGER,              -- overrides the computer's filter
  credits REAL DEFAULT 0,
  added_by INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_clients_phone ON clients(phone);
CREATE INDEX IF NOT EXISTS idx_clients_email ON clients(email);

CREATE TABLE IF NOT EXISTS client_phones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER, phone TEXT, label TEXT
);

CREATE TABLE IF NOT EXISTS client_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER, title TEXT, body TEXT,
  user_id INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS credit_packages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT,
  credits REAL,
  price REAL,            -- card price
  cash_price REAL,
  description TEXT,
  featured INTEGER DEFAULT 0,
  featured_text TEXT,
  is_default INTEGER DEFAULT 0,
  active INTEGER DEFAULT 1,
  sort INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS subscription_packages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT,
  minutes INTEGER,             -- NULL = unlimited
  daily_limit_min INTEGER,     -- NULL = no daily limit
  bw_prints INTEGER DEFAULT 0,
  color_prints INTEGER DEFAULT 0,
  price REAL,
  auto_renew_price REAL,
  cash_price REAL,
  duration_type TEXT DEFAULT 'month',  -- month / day
  duration INTEGER DEFAULT 1,
  kiosk_type_ids TEXT,          -- JSON array, empty = all types
  schedule_id INTEGER,          -- only usable in these hours
  description TEXT,
  featured INTEGER DEFAULT 0,
  active INTEGER DEFAULT 1,
  sort INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS client_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER,
  package_id INTEGER,
  minutes_left INTEGER,        -- NULL = unlimited
  bw_left INTEGER DEFAULT 0,
  color_left INTEGER DEFAULT 0,
  starts_at TEXT,
  expires_at TEXT,
  auto_renew INTEGER DEFAULT 0,
  status TEXT DEFAULT 'active', -- active / expired / canceled
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS credit_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER,
  delta REAL,
  balance_after REAL,
  kind TEXT,                 -- purchase / usage / adjust / refund / bonus
  payment_type TEXT,         -- cash / card / giftcard / other / manual
  amount_paid REAL,
  ref TEXT,
  notes TEXT,
  user_id INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ledger_client ON credit_ledger(client_id);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER,
  subtotal REAL, tax REAL, total REAL,
  method TEXT,               -- cash / card / giftcard / other
  provider TEXT, provider_ref TEXT,
  kind TEXT,                 -- credit_package / subscription / manual
  item TEXT,
  user_id INTEGER,
  location_id INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER,
  kiosk_id INTEGER,
  started_at TEXT DEFAULT (datetime('now')),
  last_tick TEXT,
  ended_at TEXT,
  minutes INTEGER DEFAULT 0,
  credits_used REAL DEFAULT 0,
  end_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_open ON sessions(ended_at);

CREATE TABLE IF NOT EXISTS usage_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER,
  client_id INTEGER,
  kiosk_id INTEGER,
  kind TEXT,                 -- minute / bw_print / color_print
  qty INTEGER,
  credits REAL,
  from_subscription INTEGER DEFAULT 0,
  printer_id INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  action TEXT,
  details TEXT,
  client_id INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);
