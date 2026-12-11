/**
 * One recipe import.
 *
 *   GET    /api/recipes/imports/:id   the import and its drafts
 *   DELETE /api/recipes/imports/:id   discard it.
 */

import { NextResponse } from 'next/server';

import { requireLiveUid } from '@/domain/api/auth';
import { problems } from '@/domain/http/api';
import {
  deleteRecipeImport,
  getRecipeImport,
} from '@/domain/db/recipe-imports';
import { getDatabase } from '@/domain/db/client';
import type { IdContext } from '@/domain/http/api';

/**
 * `GET /api/recipes/imports/:id`: the import with all its drafts. Answers 200,
 * 404 for an import the user does not have, 401 when nobody is signed in.
 */
export async function GET(
  request: Request,
  { params }: IdContext,
): Promise<Response> {
  const auth = await requireLiveUid(request);
  if (!auth.ok) {
    return auth.response;
  }
  const { id } = await params;
  const found = await getRecipeImport(getDatabase(), auth.value, id);
  return found
    ? NextResponse.json(found, {
        headers: { 'Cache-Control': 'private, no-cache' },
      })
    : problems.notFound('recipe import');
}

/**
 * `DELETE /api/recipes/imports/:id`: discard the import. Answers 204, 404 for an
 * import the user does not have, 401 when nobody is signed in.
 */
export async function DELETE(
  request: Request,
  { params }: IdContext,
): Promise<Response> {
  const auth = await requireLiveUid(request);
  if (!auth.ok) {
    return auth.response;
  }
  const { id } = await params;
  const removed = await deleteRecipeImport(getDatabase(), auth.value, id);
  return removed
    ? new NextResponse(null, { status: 204 })
    : problems.notFound('recipe import');
}
