/**
 * @packageDocumentation
 *
 * The client-safe render surface of the Cloudflare image proxy: the functions
 * that build our own `/img` addresses for pictures on other sites and decide
 * which pictures are ours to proxy ({@link imageSrc}, {@link imageSrcSet},
 * {@link isProxyableUrl}, and the allowed hosts/widths they read). This is all
 * a page or component needs to render an image, and it reaches no runtime
 * bindings, so importing it pulls no server code into the client bundle. The
 * server half, which does the fetching, scaling, caching, signing and request
 * handling, lives in `./server`.
 */

export { DEFAULT_WIDTH } from '@/domain/pure/images/cloudflare/site';
export {
  IMAGE_PATH,
  imageSrc,
  imageSrcSet,
  isAllowedHost,
  isProxyableUrl,
  snapWidth,
} from '@/domain/pure/images/cloudflare/address';
