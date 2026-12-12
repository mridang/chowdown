/**
 * @packageDocumentation
 *
 * The marker base every API request and response model extends. Extending it
 * makes the shapes of a service client easy to recognise as one family, and
 * gives shared model logic a place to live. The type holds nothing yet, on
 * purpose.
 */

/**
 * Base type for every API request and response model. It carries no members
 * today, so any object type fits it.
 * @public
 */
export type ApiModel = object;
