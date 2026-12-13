/**
 * One recipe import.
 *
 *   GET    /api/recipes/imports/:id   the import and its drafts
 *   DELETE /api/recipes/imports/:id   discard it.
 */

import { NextResponse } from 'next/server';

import { requestCookieResolver, requireLiveUid } from '@/app/_api/auth';
import { problems } from '@/domain/pure/http/api';
import { services } from '@/domain/services';
import type { CurrentUserResolver } from '@/app/_api/auth';
import type { IdContext } from '@/domain/pure/http/api';

/**
 * `GET /api/recipes/imports/:id`: the import with all its drafts. Answers 200,
 * 404 for an import the user does not have, 401 when nobody is signed in. The
 * optional third argument says who is calling, for tests; production passes none.
 */
export async function GET(
  request: Request,
  { params }: IdContext,
  resolver: CurrentUserResolver = requestCookieResolver,
): Promise<Response> {
  const auth = await requireLiveUid(request, resolver);
  if (!auth.ok) {
    return auth.response;
  }
  const { id } = await params;
  const found = await services().recipes.imports.get(auth.value, id);
  return found
    ? NextResponse.json(found, {
        headers: { 'Cache-Control': 'private, no-cache' },
      })
    : problems.notFound('recipe import');
}

/**
 * `DELETE /api/recipes/imports/:id`: discard the import. Answers 204, 404 for an
 * import the user does not have, 401 when nobody is signed in. The optional
 * third argument says who is calling, for tests; production passes none.
 */
export async function DELETE(
  request: Request,
  { params }: IdContext,
  resolver: CurrentUserResolver = requestCookieResolver,
): Promise<Response> {
  const auth = await requireLiveUid(request, resolver);
  if (!auth.ok) {
    return auth.response;
  }
  const { id } = await params;
  const removed = await services().recipes.imports.delete(auth.value, id);
  return removed
    ? new NextResponse(null, { status: 204 })
    : problems.notFound('recipe import');
}
