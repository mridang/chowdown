/**
 * @packageDocumentation
 *
 * The signed-out home page: hero, features, FAQ and the sample recipes. It
 * builds on the site shell and the recipe views, and nothing imports it but the
 * home page itself, so the site and recipe views never depend on each other.
 *
 * @example
 * ```tsx
 * import { HomeLanding } from '@/domain/views/landing';
 *
 * export default function Page() {
 *   return <HomeLanding />;
 * }
 * ```
 */

export { HomeLanding } from './home-landing';
