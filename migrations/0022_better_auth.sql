-- Better Auth owns sign-in, sessions and the OAuth server that assistants
-- connect through. This migration is additive for the release that runs
-- beside it: nothing is dropped, and every existing row keeps its id.
--
-- `users` stays the app's own record. Its `google_sub` becomes nullable, so a
-- person who signs up through Better Auth has a `users` row without one. The
-- rebuild is the one migration 0010 does, with the foreign-key checks deferred
-- so the rows that reference `users(id)` are not cascaded. The counter in
-- `sqlite_sequence` is restored, so an id is never handed out twice.
-- `session_epoch` stays, so the release still running keeps working.
--
-- Every existing person also gets a Better Auth `user` (linked to their
-- `users` row by `app_user_id`, with the email lower-cased) and a Google
-- `account` keyed by their Google subject, so signing in again finds them
-- rather than making a new person. The old OAuth tables are left in place; a
-- later migration drops them once no code reads them.
PRAGMA defer_foreign_keys = on;

CREATE TABLE users_scratch AS SELECT * FROM users;
CREATE TABLE users_seq_scratch AS
  SELECT seq FROM sqlite_sequence WHERE name = 'users';

DROP TABLE users;

CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  google_sub TEXT UNIQUE,
  email TEXT NOT NULL,
  name TEXT,
  picture TEXT,
  refresh_token_enc TEXT,
  recipes_folder_id TEXT,
  units TEXT,
  session_epoch INTEGER NOT NULL DEFAULT 0,
  last_synced_at TEXT,
  backfill_lease_until TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO users (
  id, google_sub, email, name, picture, refresh_token_enc, recipes_folder_id,
  units, session_epoch, last_synced_at, backfill_lease_until, created_at,
  updated_at
)
SELECT
  id, google_sub, email, name, picture, refresh_token_enc, recipes_folder_id,
  units, session_epoch, last_synced_at, backfill_lease_until, created_at,
  updated_at
FROM users_scratch;

UPDATE sqlite_sequence
SET seq = (SELECT seq FROM users_seq_scratch)
WHERE name = 'users'
  AND EXISTS (SELECT 1 FROM users_seq_scratch)
  AND (SELECT seq FROM users_seq_scratch) > seq;

DROP TABLE users_scratch;
DROP TABLE users_seq_scratch;

CREATE INDEX idx_users_email ON users (lower(email));

CREATE TABLE user (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  email_verified INTEGER NOT NULL,
  image TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  app_user_id INTEGER
);

-- One sign-in user per existing person, and one Google account per person,
-- keyed by Google's subject. Two rows that share an email (ignoring case) fail
-- the unique constraint on `user.email`, which rolls the migration back.
INSERT INTO user (id, name, email, email_verified, image, created_at, updated_at, app_user_id)
SELECT
  CAST(id AS TEXT),
  COALESCE(name, email),
  lower(email),
  1,
  picture,
  CAST(unixepoch(created_at) AS INTEGER) * 1000,
  CAST(unixepoch(updated_at) AS INTEGER) * 1000,
  id
FROM users
WHERE google_sub IS NOT NULL;

CREATE TABLE session (
  id TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL,
  token TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE
);
CREATE INDEX idx_session_user_id ON session (user_id);

CREATE TABLE account (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  access_token TEXT,
  refresh_token TEXT,
  id_token TEXT,
  access_token_expires_at INTEGER,
  refresh_token_expires_at INTEGER,
  scope TEXT,
  password TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_account_user_id ON account (user_id);

INSERT INTO account (id, account_id, provider_id, user_id, created_at, updated_at)
SELECT
  'google:' || google_sub,
  google_sub,
  'google',
  CAST(id AS TEXT),
  CAST(unixepoch(created_at) AS INTEGER) * 1000,
  CAST(unixepoch(updated_at) AS INTEGER) * 1000
FROM users
WHERE google_sub IS NOT NULL;

CREATE TABLE verification (
  id TEXT PRIMARY KEY,
  identifier TEXT NOT NULL,
  value TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_verification_identifier ON verification (identifier);

CREATE TABLE jwks (
  id TEXT PRIMARY KEY,
  public_key TEXT NOT NULL,
  private_key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER,
  alg TEXT,
  crv TEXT
);

CREATE TABLE oauth_client (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL UNIQUE,
  client_secret TEXT,
  client_discovery_id TEXT,
  disabled INTEGER,
  skip_consent INTEGER,
  enable_end_session INTEGER,
  subject_type TEXT,
  scopes TEXT,
  client_credentials_scopes TEXT,
  user_id TEXT REFERENCES user(id) ON DELETE CASCADE,
  created_at INTEGER,
  updated_at INTEGER,
  name TEXT,
  uri TEXT,
  icon TEXT,
  contacts TEXT,
  tos TEXT,
  policy TEXT,
  software_id TEXT,
  software_version TEXT,
  software_statement TEXT,
  redirect_uris TEXT NOT NULL,
  post_logout_redirect_uris TEXT,
  backchannel_logout_uri TEXT,
  backchannel_logout_session_required INTEGER,
  token_endpoint_auth_method TEXT,
  application_type TEXT,
  jwks TEXT,
  jwks_uri TEXT,
  grant_types TEXT,
  response_types TEXT,
  require_p_k_c_e INTEGER,
  dpop_bound_access_tokens INTEGER,
  reference_id TEXT,
  metadata TEXT
);
CREATE INDEX idx_oauth_client_user_id ON oauth_client (user_id);

CREATE TABLE oauth_resource (
  id TEXT PRIMARY KEY,
  identifier TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  access_token_ttl INTEGER,
  refresh_token_ttl INTEGER,
  signing_algorithm TEXT,
  signing_key_id TEXT,
  allowed_scopes TEXT,
  custom_claims TEXT,
  dpop_bound_access_tokens_required INTEGER,
  disabled INTEGER,
  created_at INTEGER,
  updated_at INTEGER,
  policy_version INTEGER,
  metadata TEXT
);

CREATE TABLE oauth_client_resource (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES oauth_client(client_id) ON DELETE CASCADE,
  resource_id TEXT NOT NULL REFERENCES oauth_resource(identifier) ON DELETE CASCADE,
  metadata TEXT,
  created_at INTEGER
);
CREATE INDEX idx_oauth_client_resource_client_id ON oauth_client_resource (client_id);
CREATE INDEX idx_oauth_client_resource_resource_id ON oauth_client_resource (resource_id);

CREATE TABLE oauth_refresh_token (
  id TEXT PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  client_id TEXT NOT NULL REFERENCES oauth_client(client_id) ON DELETE CASCADE,
  session_id TEXT REFERENCES session(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  reference_id TEXT,
  authorization_code_id TEXT,
  resources TEXT,
  requested_user_info_claims TEXT,
  expires_at INTEGER,
  created_at INTEGER,
  revoked INTEGER,
  rotated_at INTEGER,
  rotation_replay_response TEXT,
  rotation_replay_expires_at INTEGER,
  auth_time INTEGER,
  confirmation TEXT,
  scopes TEXT NOT NULL
);
CREATE INDEX idx_oauth_refresh_token_client_id ON oauth_refresh_token (client_id);
CREATE INDEX idx_oauth_refresh_token_session_id ON oauth_refresh_token (session_id);
CREATE INDEX idx_oauth_refresh_token_user_id ON oauth_refresh_token (user_id);
CREATE INDEX idx_oauth_refresh_token_authorization_code_id ON oauth_refresh_token (authorization_code_id);

CREATE TABLE oauth_access_token (
  id TEXT PRIMARY KEY,
  token TEXT UNIQUE,
  client_id TEXT NOT NULL REFERENCES oauth_client(client_id) ON DELETE CASCADE,
  session_id TEXT REFERENCES session(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES user(id) ON DELETE CASCADE,
  reference_id TEXT,
  authorization_code_id TEXT,
  resources TEXT,
  requested_user_info_claims TEXT,
  refresh_id TEXT REFERENCES oauth_refresh_token(id) ON DELETE CASCADE,
  expires_at INTEGER,
  created_at INTEGER,
  revoked INTEGER,
  confirmation TEXT,
  scopes TEXT NOT NULL
);
CREATE INDEX idx_oauth_access_token_client_id ON oauth_access_token (client_id);
CREATE INDEX idx_oauth_access_token_session_id ON oauth_access_token (session_id);
CREATE INDEX idx_oauth_access_token_user_id ON oauth_access_token (user_id);
CREATE INDEX idx_oauth_access_token_authorization_code_id ON oauth_access_token (authorization_code_id);
CREATE INDEX idx_oauth_access_token_refresh_id ON oauth_access_token (refresh_id);

CREATE TABLE oauth_consent (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES oauth_client(client_id) ON DELETE CASCADE,
  user_id TEXT REFERENCES user(id) ON DELETE CASCADE,
  reference_id TEXT,
  resources TEXT,
  requested_user_info_claims TEXT,
  scopes TEXT NOT NULL,
  created_at INTEGER,
  updated_at INTEGER
);
CREATE INDEX idx_oauth_consent_client_id ON oauth_consent (client_id);
CREATE INDEX idx_oauth_consent_user_id ON oauth_consent (user_id);

CREATE TABLE oauth_client_assertion (
  id TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
