CREATE TABLE licenses (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 80),
  key_hash bytea UNIQUE NOT NULL,
  suffix text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  disabled boolean NOT NULL DEFAULT false,
  hwid_hash bytea,
  bound_at timestamptz,
  last_used_at timestamptz,
  uses bigint NOT NULL DEFAULT 0
);

ALTER TABLE licenses ADD COLUMN IF NOT EXISTS hwid_hash bytea;
ALTER TABLE licenses ADD COLUMN IF NOT EXISTS bound_at timestamptz;

CREATE VIEW license_list AS
SELECT id, label, suffix, created_at, expires_at, last_used_at, uses, hwid_hash IS NOT NULL AS hwid_bound,
  CASE WHEN disabled THEN 'disabled'
       WHEN expires_at <= now() THEN 'expired'
       ELSE 'active' END AS status
FROM licenses;

CREATE TABLE sessions (
  token_hash bytea PRIMARY KEY,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '8 hours'
);

CREATE TABLE IF NOT EXISTS vend_snapshots (
  world text PRIMARY KEY CHECK (world ~ '^[A-Z0-9]{1,24}$'),
  received_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vend_listings (
  world text NOT NULL REFERENCES vend_snapshots(world) ON DELETE CASCADE,
  x smallint NOT NULL CHECK (x BETWEEN 0 AND 255),
  y smallint NOT NULL CHECK (y BETWEEN 0 AND 255),
  item_id integer NOT NULL CHECK (item_id BETWEEN 1 AND 2147483647),
  item_name text,
  price integer NOT NULL CHECK (price BETWEEN -1000000 AND 1000000),
  PRIMARY KEY (world, x, y)
);

CREATE INDEX IF NOT EXISTS vend_listings_item_id_idx ON vend_listings (item_id);

CREATE TABLE IF NOT EXISTS vend_uploads (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  license_id integer NOT NULL REFERENCES licenses(id) ON DELETE CASCADE,
  received_at timestamptz NOT NULL,
  vend_count integer NOT NULL CHECK (vend_count BETWEEN 0 AND 1000)
);

ALTER TABLE licenses
  ADD COLUMN IF NOT EXISTS vend_hash bytea UNIQUE,
  ADD COLUMN IF NOT EXISTS vend_window timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS vend_requests integer NOT NULL DEFAULT 0;
