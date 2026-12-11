/**
 * @packageDocumentation
 *
 * The one Web Crypto typing helper that the signed session token and the
 * encrypted refresh token need. The byte encoding itself comes from the shared
 * base64 codec.
 */

/**
 * Re-wrap bytes as an ArrayBuffer-backed view. Web Crypto's `BufferSource`
 * requires an `ArrayBuffer` (not the wider `ArrayBufferLike`, which includes
 * `SharedArrayBuffer`), and `TextEncoder`/views can be typed as the latter, so
 * copying through the array-like constructor guarantees the exact type.
 *
 * @param bytes - the bytes to re-wrap
 * @returns a copy typed as a `BufferSource`
 */
export function bufferSource(bytes: Uint8Array): BufferSource {
  return new Uint8Array(bytes);
}
