/**
 * @packageDocumentation
 *
 * The typed database schema — the single source of truth every repository
 * composes queries against. Column names and JS keys are kept identical
 * (snake_case) so query results line up with the row types.
 *
 * The hand-written SQL migrations in `/migrations` remain authoritative;
 * this file mirrors their result so Drizzle can type the queries. Keep it
 * in sync when adding a migration (it matches the live D1 exactly).
 */

import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

/**
 * One row per signed-in Google account. `google_sub` is Google's stable,
 * opaque user id (the OpenID `sub` claim) — the real identity key, since an
 * email can be reassigned but `sub` never changes.
 *
 * `refresh_token_enc` holds the user's Drive OAuth refresh token, encrypted
 * at rest (AES-GCM, key held only as a Worker secret). It is what lets the
 * app act on the user's Drive — writing new recipes, re-reading edits —
 * without the user being present. `recipes_folder_id` is the Drive id of the
 * "Recipes" folder chowdown created in the user's Drive. Both are null until
 * the person connects Google Drive, a separate step after signing in; if the
 * token is later lost the folder id stays, which is how "reconnect" is told
 * apart from "connect".
 */
export const users = sqliteTable(
  'users',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    /**
     * Google's subject for people who signed in before Better Auth. Null for
     * people who signed up since; their Google account is in `account`.
     */
    google_sub: text('google_sub').unique(),
    email: text('email').notNull(),
    name: text('name'),
    picture: text('picture'),
    refresh_token_enc: text('refresh_token_enc'),
    recipes_folder_id: text('recipes_folder_id'),
    /** Preferred measurement system: 'metric' | 'us' | 'imperial' | null. */
    units: text('units'),

    /**
     * Which generation of sessions is valid. A session cookie carries the epoch
     * it was issued under and is honoured only while it equals this value, so
     * bumping it signs the person out everywhere at once (migration 0013).
     */
    session_epoch: integer('session_epoch').notNull().default(0),
    /** When a Drive sync for this person was last started (ISO), for throttling (migration 0014). */
    last_synced_at: text('last_synced_at'),
    /** Until when one request owns the embeddings backfill (ISO); null when none does (migration 0014). */
    backfill_lease_until: text('backfill_lease_until'),
    created_at: text('created_at').notNull(),
    updated_at: text('updated_at').notNull(),
  },
  (table) => [index('idx_users_email').on(sql`lower(${table.email})`)],
);

/**
 * A recipe cached from the user's Drive "Recipes" folder, keyed by its Drive
 * file id. Drive is the source of truth; this table is a read cache so the
 * recipe list renders instantly and the headless MCP endpoint can answer
 * without a live Drive round-trip.
 *
 * `modified_time` mirrors Drive's `modifiedTime` and drives incremental
 * re-sync: a folder scan re-fetches only files whose Drive time is newer than
 * the cached one. `parse_error` is set when the `.cook` file fails to parse,
 * so a corrupted recipe surfaces as "couldn't parse" instead of being dropped
 * or breaking the list.
 */
export const recipes = sqliteTable(
  'recipes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    user_id: integer('user_id').references(() => users.id),
    drive_file_id: text('drive_file_id').notNull().unique(),
    name: text('name').notNull(),
    title: text('title'),
    source: text('source').notNull(),
    modified_time: text('modified_time'),
    parse_error: text('parse_error'),
    /** Curated taxonomy tags as JSON: `{ facet: string[] }` (see taxonomy.ts). */
    tags: text('tags'),

    /**
     * The normalised `>> source:` address, for finding a recipe already
     * imported from a link. Null: not worked out yet; empty: it has none.
     */
    source_url: text('source_url'),

    /**
     * When the recipe's embedding was stored; null when it has none. Kept in
     * step with the embeddings table in the same batch (migration 0020).
     */
    embedded_at: text('embedded_at'),
    /** 1 once the recipe's photo addresses are in `recipe_images` (migration 0021). */
    images_indexed: integer('images_indexed').notNull().default(0),
    first_opened_at: text('first_opened_at').notNull(),
    last_opened_at: text('last_opened_at').notNull(),
  },
  (table) => [
    // Every "all recipes for this user" read, in name order (migration 0019).
    index('idx_recipes_user_name').on(table.user_id, table.name),
    // A recipe belongs to one user and one Drive file; upserts conflict on
    // this pair so one person's sync can never overwrite another's row.
    uniqueIndex('idx_recipes_user_file').on(table.user_id, table.drive_file_id),
    index('idx_recipes_user_source_url_name').on(
      table.user_id,
      table.source_url,
      table.name,
    ),
    // The recipes still waiting for an embedding, in name order (migration 0020).
    index('idx_recipes_unembedded')
      .on(table.user_id, table.name)
      .where(sql`embedded_at is null and parse_error is null`),
    // The recipes whose photos are not in recipe_images yet (migration 0021).
    index('idx_recipes_images_unindexed')
      .on(table.user_id)
      .where(sql`images_indexed = 0`),
  ],
);

/**
 * The photo addresses a recipe lists in `>> images:`, one row each, so the
 * image proxy can check ownership by index. Kept in step with the recipe's
 * text in the same batch that writes it (migration 0021).
 */
export const recipeImages = sqliteTable(
  'recipe_images',
  {
    user_id: integer('user_id').notNull(),
    drive_file_id: text('drive_file_id').notNull(),
    url: text('url').notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.user_id, table.drive_file_id, table.url],
    }),
    index('idx_recipe_images_url').on(table.user_id, table.url),
  ],
);

/**
 * Embedding cache for semantic search. One row per recipe (keyed by Drive file
 * id), stamped with the file's `modified_time` so we only re-embed on change.
 * `vector` is the embedding as a JSON array of floats.
 */
export const embeddings = sqliteTable(
  'embeddings',
  {
    user_id: integer('user_id').notNull(),
    drive_file_id: text('drive_file_id').notNull(),
    title: text('title').notNull(),
    modified_time: text('modified_time'),
    vector: text('vector').notNull(),
    /** Precomputed nearest recipes: JSON `[{ id, title }]` (see similar.ts). */
    similar: text('similar'),
  },
  (table) => [primaryKey({ columns: [table.user_id, table.drive_file_id] })],
);

/**
 * Favourites ("hearts"): one row per (user, recipe) the user has hearted,
 * keyed by the Drive file id. Stored here rather than in Drive so toggling a
 * heart is instant and so recipe popularity can be aggregated from D1.
 */
export const favourites = sqliteTable(
  'favourites',
  {
    user_id: integer('user_id').notNull(),
    drive_file_id: text('drive_file_id').notNull(),
    created_at: text('created_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.user_id, table.drive_file_id] })],
);

/**
 * OAuth clients (assistants allowed to ask for access). `kind` is `dcr` for a
 * dynamically registered client or `cimd` for one resolved from a Client ID
 * Metadata Document (cached; `fetched_at` says how fresh). `redirect_uris` is a
 * JSON array.
 */
export const oauthClients = sqliteTable(
  'oauth_clients',
  {
    client_id: text('client_id').primaryKey(),
    kind: text('kind').notNull(),
    client_name: text('client_name').notNull(),
    redirect_uris: text('redirect_uris').notNull(),
    created_at: text('created_at').notNull(),
    fetched_at: text('fetched_at'),
    /** Until when a fetched document may be reused (from its cache headers); null for older rows and registered clients. */
    expires_at: text('expires_at'),
    /** How the client proves itself at the token endpoint: `none` (PKCE only) or `private_key_jwt`. */
    auth_method: text('auth_method').notNull().default('none'),
    /** Where the client publishes the keys it signs assertions with; set only for `private_key_jwt`. */
    jwks_uri: text('jwks_uri'),
    /** The picture the client publishes for itself; set only for a client fetched from its metadata document. */
    logo_uri: text('logo_uri'),
  },
  (table) => [
    // The background sweep finds unused clients by kind and age (migration 0019).
    index('idx_oauth_clients_kind_created').on(table.kind, table.created_at),
    index('idx_oauth_clients_kind_fetched').on(table.kind, table.fetched_at),
  ],
);

/** Client assertions already accepted (by `jti`), kept until they expire so none is used twice. */
export const oauthAssertions = sqliteTable(
  'oauth_assertions',
  {
    client_id: text('client_id').notNull(),
    jti: text('jti').notNull(),
    expires_at: integer('expires_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.client_id, table.jti] }),
    index('idx_oauth_assertions_expires').on(table.expires_at),
  ],
);

/** One user's approval of one client; revoking it revokes all its tokens. */
export const oauthGrants = sqliteTable(
  'oauth_grants',
  {
    id: text('id').primaryKey(),
    user_id: integer('user_id').notNull(),
    client_id: text('client_id').notNull(),
    scope: text('scope').notNull(),
    resource: text('resource').notNull(),
    created_at: text('created_at').notNull(),
    last_used_at: text('last_used_at'),
    revoked_at: text('revoked_at'),
  },
  (table) => [
    index('idx_oauth_grants_user_client').on(table.user_id, table.client_id),
    index('idx_oauth_grants_client').on(table.client_id),
    // The idle and revoked sweeps (migration 0019); the expression matches the
    // one in the sweep's query so the planner can use it.
    index('idx_oauth_grants_revoked_used').on(
      table.revoked_at,
      sql`coalesce(${table.last_used_at}, ${table.created_at})`,
    ),
  ],
);

/** Single-use authorization codes (hashed). `grant_id` is set once redeemed. */
export const oauthCodes = sqliteTable(
  'oauth_codes',
  {
    code_hash: text('code_hash').primaryKey(),
    client_id: text('client_id').notNull(),
    user_id: integer('user_id').notNull(),
    redirect_uri: text('redirect_uri').notNull(),
    /** Whether the authorization request carried `redirect_uri` (the token request must then repeat it). */
    redirect_uri_sent: integer('redirect_uri_sent', { mode: 'boolean' })
      .notNull()
      .default(true),
    code_challenge: text('code_challenge').notNull(),
    scope: text('scope').notNull(),
    resource: text('resource').notNull(),
    expires_at: integer('expires_at').notNull(),
    grant_id: text('grant_id'),
  },
  (table) => [index('idx_oauth_codes_expires').on(table.expires_at)],
);

/** Access and refresh tokens, stored only as SHA-256 hashes. */
export const oauthTokens = sqliteTable(
  'oauth_tokens',
  {
    token_hash: text('token_hash').primaryKey(),
    kind: text('kind').notNull(),
    grant_id: text('grant_id').notNull(),
    expires_at: integer('expires_at').notNull(),
    used_at: integer('used_at'),
  },
  (table) => [
    index('idx_oauth_tokens_grant').on(table.grant_id),
    index('idx_oauth_tokens_expires').on(table.expires_at),
  ],
);

/**
 * A user's recipe import: pasted links/text turned into drafts, readable and
 * deletable as a resource. `items` is a JSON array (see recipe_imports in the
 * migration).
 */
export const recipeImports = sqliteTable(
  'recipe_imports',
  {
    id: text('id').primaryKey(),
    user_id: integer('user_id').notNull(),
    status: text('status').notNull(),
    items: text('items').notNull(),
    /** How many drafts `items` holds; null means count them (migration 0013). */
    item_count: integer('item_count'),
    created_at: text('created_at').notNull(),
  },
  (table) => [
    index('idx_recipe_imports_user').on(table.user_id, table.created_at),
    index('idx_recipe_imports_created').on(table.created_at),
  ],
);

export const user = sqliteTable(
  'user',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    emailVerified: integer('email_verified', { mode: 'boolean' }).notNull(),
    image: text('image'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    appUserId: integer('app_user_id'),
  },
  (table) => [index('idx_user_app_user_id').on(table.appUserId)],
);

export const session = sqliteTable(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    token: text('token').notNull().unique(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (table) => [index('idx_session_user_id').on(table.userId)],
);

export const account = sqliteTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: integer('access_token_expires_at', {
      mode: 'timestamp_ms',
    }),
    refreshTokenExpiresAt: integer('refresh_token_expires_at', {
      mode: 'timestamp_ms',
    }),
    scope: text('scope'),
    password: text('password'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    index('idx_account_user_id').on(table.userId),
    index('idx_account_provider').on(table.providerId, table.accountId),
  ],
);

export const verification = sqliteTable(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('idx_verification_identifier').on(table.identifier)],
);

export const jwks = sqliteTable('jwks', {
  id: text('id').primaryKey(),
  publicKey: text('public_key').notNull(),
  privateKey: text('private_key').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }),
  alg: text('alg'),
  crv: text('crv'),
});

export const oauthClient = sqliteTable(
  'oauth_client',
  {
    id: text('id').primaryKey(),
    clientId: text('client_id').notNull().unique(),
    clientSecret: text('client_secret'),
    clientDiscoveryId: text('client_discovery_id'),
    disabled: integer('disabled', { mode: 'boolean' }),
    skipConsent: integer('skip_consent', { mode: 'boolean' }),
    enableEndSession: integer('enable_end_session', { mode: 'boolean' }),
    subjectType: text('subject_type'),
    scopes: text('scopes'),
    clientCredentialsScopes: text('client_credentials_scopes'),
    userId: text('user_id').references(() => user.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }),
    name: text('name'),
    uri: text('uri'),
    icon: text('icon'),
    contacts: text('contacts'),
    tos: text('tos'),
    policy: text('policy'),
    softwareId: text('software_id'),
    softwareVersion: text('software_version'),
    softwareStatement: text('software_statement'),
    redirectUris: text('redirect_uris').notNull(),
    postLogoutRedirectUris: text('post_logout_redirect_uris'),
    backchannelLogoutUri: text('backchannel_logout_uri'),
    backchannelLogoutSessionRequired: integer(
      'backchannel_logout_session_required',
      { mode: 'boolean' },
    ),
    tokenEndpointAuthMethod: text('token_endpoint_auth_method'),
    applicationType: text('application_type'),
    jwks: text('jwks'),
    jwksUri: text('jwks_uri'),
    grantTypes: text('grant_types'),
    responseTypes: text('response_types'),
    requirePKCE: integer('require_p_k_c_e', { mode: 'boolean' }),
    dpopBoundAccessTokens: integer('dpop_bound_access_tokens', {
      mode: 'boolean',
    }),
    referenceId: text('reference_id'),
    metadata: text('metadata'),
  },
  (table) => [index('idx_oauth_client_user_id').on(table.userId)],
);

export const oauthResource = sqliteTable('oauth_resource', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull().unique(),
  name: text('name').notNull(),
  accessTokenTtl: integer('access_token_ttl'),
  refreshTokenTtl: integer('refresh_token_ttl'),
  signingAlgorithm: text('signing_algorithm'),
  signingKeyId: text('signing_key_id'),
  allowedScopes: text('allowed_scopes'),
  customClaims: text('custom_claims'),
  dpopBoundAccessTokensRequired: integer('dpop_bound_access_tokens_required', {
    mode: 'boolean',
  }),
  disabled: integer('disabled', { mode: 'boolean' }),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }),
  policyVersion: integer('policy_version'),
  metadata: text('metadata'),
});

export const oauthClientResource = sqliteTable(
  'oauth_client_resource',
  {
    id: text('id').primaryKey(),
    clientId: text('client_id')
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: 'cascade' }),
    resourceId: text('resource_id')
      .notNull()
      .references(() => oauthResource.identifier, { onDelete: 'cascade' }),
    metadata: text('metadata'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }),
  },
  (table) => [
    index('idx_oauth_client_resource_client_id').on(table.clientId),
    index('idx_oauth_client_resource_resource_id').on(table.resourceId),
  ],
);

export const oauthRefreshToken = sqliteTable(
  'oauth_refresh_token',
  {
    id: text('id').primaryKey(),
    token: text('token').notNull().unique(),
    clientId: text('client_id')
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: 'cascade' }),
    sessionId: text('session_id').references(() => session.id, {
      onDelete: 'cascade',
    }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    referenceId: text('reference_id'),
    authorizationCodeId: text('authorization_code_id'),
    resources: text('resources'),
    requestedUserInfoClaims: text('requested_user_info_claims'),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }),
    revoked: integer('revoked', { mode: 'timestamp_ms' }),
    rotatedAt: integer('rotated_at', { mode: 'timestamp_ms' }),
    rotationReplayResponse: text('rotation_replay_response'),
    rotationReplayExpiresAt: integer('rotation_replay_expires_at', {
      mode: 'timestamp_ms',
    }),
    authTime: integer('auth_time', { mode: 'timestamp_ms' }),
    confirmation: text('confirmation'),
    scopes: text('scopes').notNull(),
  },
  (table) => [
    index('idx_oauth_refresh_token_client_id').on(table.clientId),
    index('idx_oauth_refresh_token_session_id').on(table.sessionId),
    index('idx_oauth_refresh_token_user_id').on(table.userId),
    index('idx_oauth_refresh_token_authorization_code_id').on(
      table.authorizationCodeId,
    ),
    index('idx_oauth_refresh_token_expires_at').on(table.expiresAt),
  ],
);

export const oauthAccessToken = sqliteTable(
  'oauth_access_token',
  {
    id: text('id').primaryKey(),
    token: text('token').unique(),
    clientId: text('client_id')
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: 'cascade' }),
    sessionId: text('session_id').references(() => session.id, {
      onDelete: 'cascade',
    }),
    userId: text('user_id').references(() => user.id, { onDelete: 'cascade' }),
    referenceId: text('reference_id'),
    authorizationCodeId: text('authorization_code_id'),
    resources: text('resources'),
    requestedUserInfoClaims: text('requested_user_info_claims'),
    refreshId: text('refresh_id').references(() => oauthRefreshToken.id, {
      onDelete: 'cascade',
    }),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }),
    revoked: integer('revoked', { mode: 'timestamp_ms' }),
    confirmation: text('confirmation'),
    scopes: text('scopes').notNull(),
  },
  (table) => [
    index('idx_oauth_access_token_client_id').on(table.clientId),
    index('idx_oauth_access_token_session_id').on(table.sessionId),
    index('idx_oauth_access_token_user_id').on(table.userId),
    index('idx_oauth_access_token_authorization_code_id').on(
      table.authorizationCodeId,
    ),
    index('idx_oauth_access_token_refresh_id').on(table.refreshId),
    index('idx_oauth_access_token_expires_at').on(table.expiresAt),
  ],
);

export const oauthConsent = sqliteTable(
  'oauth_consent',
  {
    id: text('id').primaryKey(),
    clientId: text('client_id')
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: 'cascade' }),
    userId: text('user_id').references(() => user.id, { onDelete: 'cascade' }),
    referenceId: text('reference_id'),
    resources: text('resources'),
    requestedUserInfoClaims: text('requested_user_info_claims'),
    scopes: text('scopes').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }),
  },
  (table) => [
    index('idx_oauth_consent_client_id').on(table.clientId),
    index('idx_oauth_consent_user_id').on(table.userId),
    index('idx_oauth_consent_updated_at').on(table.updatedAt),
  ],
);

export const oauthClientAssertion = sqliteTable('oauth_client_assertion', {
  id: text('id').primaryKey(),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
});
