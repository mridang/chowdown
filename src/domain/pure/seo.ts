/**
 * @packageDocumentation
 *
 * Structured data (schema.org, as JSON-LD) for the public landing page, so
 * search engines and assistants can say what the site is without guessing.
 */

import {
  SITE_APPLICATION_CATEGORY,
  SITE_DESCRIPTION,
  SITE_FEATURES,
  SITE_NAME,
  SITE_REQUIREMENTS,
  SITE_URL,
} from '@/domain/pure/site';

/**
 * The landing page's structured data: the organization, the site and the app.
 * What is particular to the app (its schema.org category, what a visitor must
 * have, and its feature list) comes from `@/domain/pure/site`.
 *
 * @returns the JSON-LD graph, ready to be turned into text with {@link jsonLdText}
 */
export function landingJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${SITE_URL}/#organization`,
        name: SITE_NAME,
        url: SITE_URL,
        logo: `${SITE_URL}/icons/icon-512.png`,
      },
      {
        '@type': 'WebSite',
        '@id': `${SITE_URL}/#website`,
        url: SITE_URL,
        name: SITE_NAME,
        description: SITE_DESCRIPTION,
        inLanguage: 'en',
        publisher: { '@id': `${SITE_URL}/#organization` },
      },
      {
        '@type': 'WebApplication',
        '@id': `${SITE_URL}/#app`,
        name: SITE_NAME,
        url: SITE_URL,
        description: SITE_DESCRIPTION,
        applicationCategory: SITE_APPLICATION_CATEGORY,
        operatingSystem: 'Any',
        browserRequirements: SITE_REQUIREMENTS,
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        featureList: SITE_FEATURES,
        publisher: { '@id': `${SITE_URL}/#organization` },
      },
    ],
  };
}

/**
 * JSON-LD as text that is safe to put inside a `<script>` element: a `<` in the
 * data can never close the tag or open a comment.
 *
 * @param data - the structured data to write out
 * @returns the JSON text, with every `<` escaped
 */
export function jsonLdText(data: unknown): string {
  return JSON.stringify(data).replaceAll('<', String.raw`\u003c`);
}
