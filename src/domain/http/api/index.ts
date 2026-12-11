/**
 * @packageDocumentation
 *
 * The server-side REST/JSON layer for the API, in one package: the pure
 * primitives — RFC 9457 problem responses and the standard catalogue, size-
 * and type-checked body reading, and the cursor-pagination primitives — the
 * success vocabulary (`ok`/`created`/`noContent`/`page`) a handler returns, and
 * the Next-aware ApiController that wires typed endpoints to them and renders
 * the response. The browser-side helper for reading these responses lives in
 * `@/domain/views/api`, not here.
 */
export { problem, problems, type ProblemBody } from '@/domain/http/api/problem';
export {
  readJson,
  readJsonObject,
  isObject,
  type Body,
  type ObjectBody,
} from '@/domain/http/api/json';
export {
  readBodyText,
  readJsonBody,
  readFormBody,
  type TextBody,
  type JsonBody,
  type FormBody,
} from '@/domain/http/api/body';
export {
  DEFAULT_LIMIT,
  MAX_LIMIT,
  encodeCursor,
  decodeCursor,
  parseLimit,
  sliceAfter,
  type CursorPosition,
  type Slice,
} from '@/domain/http/api/pagination';
export {
  entityTag,
  ifMatchSatisfied,
  ifNoneMatchHit,
} from '@/domain/http/api/etag';
export {
  ok,
  created,
  accepted,
  noContent,
  page,
} from '@/domain/http/api/results';
export {
  ApiController,
  type ApiControllerOptions,
  type ApiResponse,
  type Endpoint,
  type HttpMethod,
  type RouteHandler,
} from '@/domain/http/api/controller';
export {
  type IdContext,
  type RouteContext,
} from '@/domain/http/api/route-context';
