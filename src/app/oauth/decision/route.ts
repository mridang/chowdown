/**
 * @packageDocumentation
 *
 * `POST /oauth/decision`: the approval screen's answer. It needs a signed-in
 * browser and a same-origin form post, narrows the grant to read-only when the
 * person chose that, and hands the decision to the OAuth server, which answers
 * with where to send the person next (back to the app, with a code or an
 * `access_denied`).
 */

import { NextResponse } from 'next/server';
import { services } from '@/domain/services';

import { RequestGuard } from '@/domain/modules/identity';
import { SCOPE_WRITE } from '@/domain/mcp/app';
import { appOrigins } from '@/lib/cloudflare';

export const dynamic = 'force-dynamic';

/**
 * `POST /oauth/decision`: record the person's choice and redirect them on.
 *
 * @param request - the form post from the approval screen
 * @returns a redirect back to the app, or a refusal
 */
export async function POST(request: Request): Promise<Response> {
  if (
    !new RequestGuard().isSameOriginPost(
      request.headers,
      appOrigins.of(request),
    )
  ) {
    return new NextResponse('Cross-site request refused.', { status: 403 });
  }
  const form = await request.formData();
  const field = (name: string): string => {
    const value = form.get(name);
    return typeof value === 'string' ? value : '';
  };
  const readOnly = field('access') === 'read';
  const scope = field('scope')
    .split(' ')
    .filter((each) => each !== '' && !(readOnly && each === SCOPE_WRITE))
    .join(' ');
  try {
    const answer = await services()
      .identity.auth()
      .api.oauth2Consent({
        body: {
          accept: field('decision') === 'approve',
          scope,
          oauth_query: field('oauth_query'),
        },
        headers: request.headers,
      });
    return NextResponse.redirect(answer.url, 303);
  } catch {
    return new NextResponse(
      'This request has expired. Start again from the app.',
      { status: 400 },
    );
  }
}
