-- Accounts of the den's publishing service. Secrets are here only as SHA-256 hashes.
CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,      -- never used again, not even after an account is deleted
  handle TEXT UNIQUE,                        -- the public name, chosen after the first login
  created INTEGER NOT NULL,
  deleted INTEGER
);
CREATE TABLE IF NOT EXISTS identities (                    -- how somebody logs in: one or more for each account
  provider TEXT NOT NULL CHECK (provider IN ('github', 'google')),
  subject TEXT NOT NULL,                     -- the provider's own number for the person, which never changes hands
  account INTEGER NOT NULL REFERENCES accounts(id),
  email TEXT,                                -- only an address that the provider says it verified
  added INTEGER NOT NULL,
  PRIMARY KEY (provider, subject)
);
CREATE INDEX IF NOT EXISTS identities_account ON identities(account);
CREATE TABLE IF NOT EXISTS sessions (
  hash TEXT PRIMARY KEY,
  account INTEGER NOT NULL REFERENCES accounts(id),
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS logins (                        -- on the way to a provider and back
  hash TEXT PRIMARY KEY,
  browser TEXT NOT NULL,
  provider TEXT NOT NULL,
  verifier TEXT NOT NULL,
  link INTEGER,                              -- the account to add this login to
  expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account INTEGER NOT NULL REFERENCES accounts(id),
  name TEXT NOT NULL,
  hash TEXT NOT NULL UNIQUE,
  may_new INTEGER NOT NULL,                  -- publish names that nobody has
  packages TEXT NOT NULL,                    -- a JSON list of names or `prefix*`; empty means all
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  used INTEGER,
  revoked INTEGER
);
CREATE TABLE IF NOT EXISTS names (
  name TEXT PRIMARY KEY,
  created INTEGER NOT NULL,
  first INTEGER REFERENCES accounts(id)      -- empty for a name that came by pull request
);
CREATE TABLE IF NOT EXISTS owners (
  name TEXT NOT NULL REFERENCES names(name),
  kind TEXT NOT NULL CHECK (kind IN ('account', 'github')),
  who TEXT NOT NULL,                         -- an account here, or the number of one at GitHub
  PRIMARY KEY (name, kind, who)
);
CREATE TABLE IF NOT EXISTS releases (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL REFERENCES names(name),
  version TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  size INTEGER NOT NULL,
  account INTEGER REFERENCES accounts(id),
  meta TEXT NOT NULL,                        -- what the den's index will say, as the publisher's rat wrote it
  state TEXT NOT NULL CHECK (state IN ('waiting', 'refused', 'ready', 'published')),
  why TEXT,
  created INTEGER NOT NULL,
  decided INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS releases_once ON releases(name, version) WHERE state <> 'refused';
CREATE INDEX IF NOT EXISTS releases_account ON releases(account, created);
CREATE TABLE IF NOT EXISTS events (                        -- what was done to an account, for its owner to see
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account INTEGER NOT NULL,
  at INTEGER NOT NULL,
  what TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_account ON events(account, at);
CREATE TABLE IF NOT EXISTS told (                          -- the uploads that the keeper had an email about
  release TEXT PRIMARY KEY,
  at INTEGER NOT NULL
);
