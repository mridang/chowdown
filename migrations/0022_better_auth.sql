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
-- rather than making a new person.
--
-- Two people can share an email, ignoring case: master kept them apart before
-- the email was unique. The lowest `users.id` of each email keeps it; every
-- other person gets the placeholder `<id>@duplicate.invalid`, which is never a
-- real address, and their own account still signs them in.
--
-- Connected assistants keep working: each `oauth_clients` row becomes an
-- `oauth_client` with the same `client_id`, and each live `oauth_grants` row
-- becomes an `oauth_consent` with the same id (the connections API's
-- `grant_id`). Old access and refresh tokens are stored as hashes, so they
-- cannot be carried; an assistant asks for a new token once, and the saved
-- consent means it does not ask the person again.
--
-- Times are the ISO text of the old rows, read as Julian days and converted to
-- epoch milliseconds (Better Auth's timestamp_ms). A time that cannot be read
-- becomes now, so no row is refused for its date.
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

-- One sign-in user per existing person. The lowest id of each email keeps the
-- address; any later person with the same address gets the placeholder.
INSERT INTO user (id, name, email, email_verified, image, created_at, updated_at, app_user_id)
SELECT
  CAST(u.id AS TEXT),
  coalesce(u.name, lower(u.email)),
  CASE
    WHEN u.id = (SELECT min(d.id) FROM users d WHERE lower(d.email) = lower(u.email))
      THEN lower(u.email)
    ELSE CAST(u.id AS TEXT) || '@duplicate.invalid'
  END,
  1,
  u.picture,
  coalesce(CAST(round((julianday(u.created_at) - 2440587.5) * 86400000) AS INTEGER), CAST(round((julianday('now') - 2440587.5) * 86400000) AS INTEGER)),
  coalesce(CAST(round((julianday(u.updated_at) - 2440587.5) * 86400000) AS INTEGER), CAST(round((julianday('now') - 2440587.5) * 86400000) AS INTEGER)),
  u.id
FROM users u
WHERE u.google_sub IS NOT NULL;

CREATE INDEX idx_user_app_user_id ON user (app_user_id);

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
CREATE INDEX idx_account_provider ON account (provider_id, account_id);

INSERT INTO account (id, account_id, provider_id, user_id, created_at, updated_at)
SELECT
  'google:' || u.google_sub,
  u.google_sub,
  'google',
  CAST(u.id AS TEXT),
  coalesce(CAST(round((julianday(u.created_at) - 2440587.5) * 86400000) AS INTEGER), CAST(round((julianday('now') - 2440587.5) * 86400000) AS INTEGER)),
  coalesce(CAST(round((julianday(u.updated_at) - 2440587.5) * 86400000) AS INTEGER), CAST(round((julianday('now') - 2440587.5) * 86400000) AS INTEGER))
FROM users u
WHERE u.google_sub IS NOT NULL;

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

-- Assistants that connected before this release keep their client id, so they
-- do not register again. Old clients were public (PKCE only) or proved who they
-- are with a private key published at `jwks_uri`; neither kept a secret, so
-- `client_secret` stays empty. Old `redirect_uris` is already a JSON array.
INSERT INTO oauth_client (
  id, client_id, client_secret, disabled, skip_consent, subject_type, scopes,
  user_id, created_at, updated_at, name, icon, redirect_uris,
  token_endpoint_auth_method, jwks_uri, grant_types, response_types,
  require_p_k_c_e
)
SELECT
  c.client_id,
  c.client_id,
  NULL,
  0,
  0,
  'public',
  NULL,
  NULL,
  coalesce(CAST(round((julianday(c.created_at) - 2440587.5) * 86400000) AS INTEGER), CAST(round((julianday('now') - 2440587.5) * 86400000) AS INTEGER)),
  coalesce(CAST(round((julianday(coalesce(c.fetched_at, c.created_at)) - 2440587.5) * 86400000) AS INTEGER), CAST(round((julianday('now') - 2440587.5) * 86400000) AS INTEGER)),
  c.client_name,
  c.logo_uri,
  c.redirect_uris,
  CASE WHEN c.auth_method = 'private_key_jwt' THEN 'private_key_jwt' ELSE 'none' END,
  c.jwks_uri,
  '["authorization_code","refresh_token"]',
  '["code"]',
  1
FROM oauth_clients c;

-- The MCP resource, as Better Auth seeds it on first use, and every carried
-- client linked to it. Better Auth refuses a client that is not linked to the
-- resource it asks for (`enforcePerClientResources` is on by default) with
-- `invalid_target`, and the link is written only when a client registers, so
-- without these rows no carried client could authorize. The seed later finds
-- the identifier present and leaves the row alone.
INSERT INTO oauth_resource (
  id, identifier, name, disabled, dpop_bound_access_tokens_required,
  created_at, updated_at, policy_version
)
VALUES (
  'chowdown-mcp-resource',
  'https://chowdown.apps.mrida.ng/mcp',
  'https://chowdown.apps.mrida.ng/mcp',
  0,
  0,
  CAST(round((julianday('now') - 2440587.5) * 86400000) AS INTEGER),
  CAST(round((julianday('now') - 2440587.5) * 86400000) AS INTEGER),
  1
);

INSERT INTO oauth_client_resource (id, client_id, resource_id, metadata, created_at)
SELECT
  'mcp-' || c.client_id,
  c.client_id,
  'https://chowdown.apps.mrida.ng/mcp',
  NULL,
  c.created_at
FROM oauth_client c;

-- Each person's live approvals, one per client: the newest grant of each pair
-- of person and client. Revoked grants stay revoked, and a grant whose client
-- or person is not carried is left out, so no foreign key is broken.
INSERT INTO oauth_consent (
  id, client_id, user_id, reference_id, resources, requested_user_info_claims,
  scopes, created_at, updated_at
)
SELECT
  g.id,
  g.client_id,
  CAST(g.user_id AS TEXT),
  NULL,
  json_array(g.resource),
  NULL,
  CASE
    WHEN trim(g.scope) = '' THEN '[]'
    ELSE '["' || replace(trim(g.scope), ' ', '","') || '"]'
  END,
  coalesce(CAST(round((julianday(g.created_at) - 2440587.5) * 86400000) AS INTEGER), CAST(round((julianday('now') - 2440587.5) * 86400000) AS INTEGER)),
  coalesce(CAST(round((julianday(coalesce(g.last_used_at, g.created_at)) - 2440587.5) * 86400000) AS INTEGER), CAST(round((julianday('now') - 2440587.5) * 86400000) AS INTEGER))
FROM oauth_grants g
WHERE g.revoked_at IS NULL
  AND CAST(g.user_id AS TEXT) IN (SELECT id FROM user)
  AND g.client_id IN (SELECT client_id FROM oauth_client)
  AND g.rowid = (
    SELECT d.rowid
    FROM oauth_grants d
    WHERE d.user_id = g.user_id
      AND d.client_id = g.client_id
      AND d.revoked_at IS NULL
    ORDER BY d.created_at DESC, d.rowid DESC
    LIMIT 1
  );

-- The sweep that ends stale approvals and expired tokens reads by these dates.
CREATE INDEX idx_oauth_consent_updated_at ON oauth_consent (updated_at);
CREATE INDEX idx_oauth_access_token_expires_at ON oauth_access_token (expires_at);
CREATE INDEX idx_oauth_refresh_token_expires_at ON oauth_refresh_token (expires_at);
