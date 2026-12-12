/**
 * @packageDocumentation
 *
 * The combined schema: the tables of every module. Hand-written SQL migrations
 * stay authoritative; this file mirrors them so Drizzle can type the queries.
 */

export {
  account,
  jwks,
  oauthAccessToken,
  oauthClient,
  oauthClientAssertion,
  oauthClientResource,
  oauthConsent,
  oauthRefreshToken,
  oauthResource,
  session,
  user,
  users,
  verification,
} from '@/domain/modules/identity/schema';
export { favourites } from '@/domain/modules/favourites/schema';
export { embeddings } from '@/domain/modules/search/schema';
export {
  recipeImages,
  recipeImports,
  recipes,
} from '@/domain/modules/recipes/schema';
export {
  oauthAssertions,
  oauthClients,
  oauthCodes,
  oauthGrants,
  oauthTokens,
} from '@/domain/modules/oauth/schema';
