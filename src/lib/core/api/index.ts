/**
 * @packageDocumentation
 *
 * The server-side REST/JSON layer for the API, in one package: the pure
 * primitives — RFC 9457 problem responses and the standard catalogue, size-
 * and type-checked body reading, and the cursor-pagination primitives — the
 * success vocabulary (`ok`/`created`/`noContent`/`page`) a handler returns, and
 * the Next-aware ApiController that wires typed endpoints to them and renders
 * the response. The browser-side helper for reading these responses lives in
 * `@/components/api`, not here.
 */
export { problem, problems, type ProblemBody } from '@/lib/core/api/problem';
export {
  readJson,
  readJsonObject,
  isObject,
  type Body,
  type ObjectBody,
} from '@/lib/core/api/json';
export {
  readBodyText,
  readJsonBody,
  readFormBody,
  type TextBody,
  type JsonBody,
  type FormBody,
} from '@/lib/core/api/body';
export {
  DEFAULT_LIMIT,
  MAX_LIMIT,
  encodeCursor,
  decodeCursor,
  parseLimit,
  sliceAfter,
  type CursorPosition,
  type Slice,
} from '@/lib/core/api/pagination';
export {
  entityTag,
  ifMatchSatisfied,
  ifNoneMatchHit,
} from '@/lib/core/api/etag';
export { ok, created, accepted, noContent, page } from '@/lib/core/api/results';
export {
  ApiController,
  type ApiControllerOptions,
  type ApiResponse,
  type Endpoint,
  type HttpMethod,
  type RouteHandler,
} from '@/lib/core/api/controller';
export {
  type IdContext,
  type RouteContext,
} from '@/lib/core/api/route-context';
