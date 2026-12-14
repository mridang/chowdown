import { access } from 'node:fs/promises';

const EMNAPI = /^@emnapi\//u;

/** The globs, only for a folder this app has, so knip finds nothing to hint about. */
const whenPresent = async (folder: string, glob: string) => {
  try {
    await access(folder);
    return [glob];
  } catch {
    return [];
  }
};

/** The knip configuration; a function, because looking for the folders is asynchronous. */
async function config() {
  return {
    entry: [
      'open-next.config.ts',
      // Bundled to standalone pages by build:views, never imported.
      ...(await whenPresent(
        'src/domain/mcp/tools',
        'src/domain/mcp/tools/*/view.tsx',
      )),
    ],
    // The web and webhooks libraries are copied byte for byte from plumbline,
    // which uses them; this app does not use them yet, so knip keeps them out.
    ignore: [
      'public/**',
      'src/lib/web/**',
      'src/lib/webhooks/**',
      ...(await whenPresent('skills', 'skills/**')),
    ],
    // The @emnapi packages are listed only so the lockfile carries the
    // WebAssembly runtime that `npm ci` needs on Linux.
    ignoreDependencies: [EMNAPI],
    tags: ['+public'],
  };
}

export default config;
