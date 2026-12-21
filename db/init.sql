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
