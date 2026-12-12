/**
 * @packageDocumentation
 *
 * The combined schema: the tables of every module. Hand-written SQL migrations
 * stay authoritative; this file mirrors them so Drizzle can type the queries.
 */

export { users } from '@/domain/modules/identity/schema';
export {
  account,
  jwks,
  session,
  user,
  verification,
} from '@/domain/modules/session/schema';
export { favourites } from '@/domain/modules/favourites/schema';
export { embeddings } from '@/domain/modules/search/schema';
export {
  recipeImages,
  recipeImports,
  recipes,
} from '@/domain/modules/recipes/schema';
export {
  oauthAccessToken,
  oauthAssertions,
  oauthClient,
  oauthClientAssertion,
  oauthClientResource,
  oauthClients,
  oauthCodes,
  oauthConsent,
  oauthGrants,
  oauthRefreshToken,
  oauthResource,
  oauthTokens,
} from '@/domain/modules/oauth/schema';
