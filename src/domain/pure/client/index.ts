/**
 * @packageDocumentation
 *
 * The HTTP client building blocks that every API client in the domain layer
 * shares. A caller gets a {@link Result} back from a {@link JsonClient}, and
 * each request or response model extends {@link ApiModel}. Import from this
 * barrel rather than from the individual files.
 */

export type { Result } from '@/domain/pure/client/result';
export { JsonClient } from '@/domain/pure/client/json-client';
export type { JsonRequest } from '@/domain/pure/client/json-client';
export type { ApiModel } from '@/domain/pure/client/api-model';
