import { fileURLToPath } from 'node:url';
import { includeIgnoreFile } from '@eslint/compat';
import mridangPlugin from '@mridang/eslint-defaults';
import drizzle from 'eslint-plugin-drizzle';

/** The domain modules, one folder each under `src/domain/modules`. */
const MODULES = [
  'budget',
  'drive',
  'favourites',
  'identity',
  'oauth',
  'recipes',
  'search',
  'session',
];

export default [
  includeIgnoreFile(fileURLToPath(new URL('.gitignore', import.meta.url))),
  {
    ignores: [
      'worker-configuration.d.ts',
      'migrations/**',
      // JSONC config — comments/trailing commas trip the strict JSON
      // language the eslint-defaults preset registers for it.
      'wrangler.jsonc',
      // src/worker.ts is the wrangler entry. It imports from
      // `.open-next/worker.js` (generated post-build) and is excluded
      // from tsconfig — type-aware lint can't parse it.
      'src/worker.ts',
    ],
  },
  ...mridangPlugin.configs.recommended,
  {
    languageOptions: {
      parserOptions: {
        project: './tsconfig.json',
        tsconfigRootDir: import.meta.dirname,
      },
    },
    settings: {
      // `cloudflare:workers` is a Workers runtime built-in (like Node's
      // `node:` modules) — an ambient module with no file to resolve to.
      // Whitelist it globally so `import/no-unresolved` stays active for
      // everything else.
      'import/core-modules': ['cloudflare:workers'],
    },
  },
  {
    // Tailwind v4 drives styling through at-rules (@theme, @apply,
    // @custom-variant, …) that the css plugin's at-rule validator doesn't
    // know about. Tailwind owns this syntax, so disable just that check
    // for CSS while keeping the rest of the css ruleset active.
    // Next.js font loaders inject custom properties (e.g. --font-geist-sans,
    // --font-geist-mono) at runtime that the property validator can't see,
    // so disable no-invalid-properties for the same reason.
    files: ['**/*.css'],
    rules: {
      'css/no-invalid-at-rules': 'off',
      'css/no-invalid-properties': 'off',
    },
  },
  {
    // Drizzle safety net: a bare .delete()/.update() on the db wipes or
    // rewrites the whole table. Require a .where() on every one. Our
    // drizzle instance is reached as `this.db` in the repositories.
    files: ['src/**/*.ts'],
    plugins: { drizzle },
    rules: {
      'drizzle/enforce-delete-with-where': [
        'error',
        { drizzleObjectName: ['db'] },
      ],
      'drizzle/enforce-update-with-where': [
        'error',
        { drizzleObjectName: ['db'] },
      ],
    },
  },
  {
    // TypeScript checks unresolved identifiers better than eslint's
    // core no-undef, and the latter doesn't see Cloudflare Workers
    // ambient globals (D1Database, Fetcher, CloudflareEnv).
    files: ['**/*.ts', '**/*.tsx', '**/*.mts'],
    rules: {
      'no-undef': 'off',
      // The next/* plugin shipped via mridang's config doesn't load
      // here. Disable the unresolved rule definition rather than wire
      // the plugin since the underlying check is already covered by
      // next-config-typescript's compiler-level rules.
      '@next/next/no-img-element': 'off',
    },
  },
  {
    // Large data or adapter file kept as one module.
    files: [
      'test/domain/db/oauth.test.ts',
      'test/domain/mcp/http.test.ts',
      'test/domain/mcp/tool-calls.test.ts',
    ],
    rules: { 'sonarjs/max-lines': 'off' },
  },
  {
    // A package's services never import its views: a view is reached from
    // pages and other views only. The MCP app pages (`src/views`, and the
    // `dist/views` they are bundled into) are not the packages' React views.
    files: ['src/domain/**/*.ts', 'src/domain/**/*.tsx'],
    ignores: ['src/domain/views/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/views',
                '**/views/**',
                '!**/dist/views',
                '!**/dist/views/**',
                '!@/views',
                '!@/views/**',
              ],
              message:
                'Services never import views: a view is reached from pages and other views only.',
            },
          ],
        },
      ],
    },
  },
  ...MODULES.map((name) => ({
    // A module imports only its own files, `@/lib` and `@/utils`. It never
    // imports another module, a workflow, the composition root, the database
    // client, a view or the app: what it needs from elsewhere is a port it
    // declares itself, and `src/domain/services.ts` satisfies it.
    files: [`src/domain/modules/${name}/**/*.ts`],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: MODULES.filter((other) => other !== name).flatMap(
                (other) => [
                  `@/domain/modules/${other}`,
                  `@/domain/modules/${other}/**`,
                ],
              ),
              message:
                'A module never imports another module: declare a port in ports.ts and let services.ts satisfy it.',
            },
            {
              group: [
                '@/domain/workflows',
                '@/domain/workflows/**',
                '@/domain/services',
                '@/domain/db',
                '@/domain/db/**',
                '@/app',
                '@/app/**',
              ],
              message:
                'A module never imports a workflow, the composition root, the database client or the app.',
            },
            {
              group: ['**/views', '**/views/**', '@/domain/views/**'],
              message: 'A module never imports a view.',
            },
          ],
        },
      ],
    },
  })),
  {
    // A workflow changes state in two or more modules through their services.
    // It holds no table, query or repository of its own.
    files: ['src/domain/workflows/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/repository',
                '**/schema',
                '@/domain/db',
                '@/domain/db/**',
                '@/app',
                '@/app/**',
                '@/domain/views/**',
              ],
              message:
                'A workflow imports module services and types only, never a repository, a table, the database client, a view or the app.',
            },
          ],
        },
      ],
    },
  },
  {
    // The read-model workflows: their SQL joins tables of several modules in
    // one atomic batch, so they may use the tables and the database client.
    files: [
      'src/domain/workflows/account-eraser.ts',
      'src/domain/workflows/forget-recipe.ts',
      'src/domain/workflows/prune-embeddings.ts',
      'src/domain/workflows/prune-orphan-embeddings.ts',
      'src/domain/workflows/read-recipe-page.ts',
      'src/domain/workflows/store-embedding.ts',
    ],
    rules: { 'no-restricted-imports': 'off' },
  },
  {
    // Modules and workflows export classes, types and constants only: behaviour
    // lives in classes with constructor injection, never in exported free
    // functions or exported arrow or function expressions.
    files: ['src/domain/modules/**/*.ts', 'src/domain/workflows/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'ExportNamedDeclaration > FunctionDeclaration',
          message:
            'Modules and workflows export classes, not free functions: make it a method of a class.',
        },
        {
          selector: 'ExportNamedDeclaration > TSDeclareFunction',
          message:
            'Modules and workflows export classes, not free functions: make it a method of a class.',
        },
        {
          selector:
            'ExportDefaultDeclaration > :matches(FunctionDeclaration, ArrowFunctionExpression, FunctionExpression)',
          message:
            'Modules and workflows export classes, not free functions: make it a method of a class.',
        },
        {
          selector:
            'ExportNamedDeclaration > VariableDeclaration > VariableDeclarator > :matches(ArrowFunctionExpression, FunctionExpression)',
          message:
            'Modules and workflows export classes, not exported arrow or function constants: make it a method of a class.',
        },
      ],
    },
  },
  {
    // Pages reach a feature's views through its barrel (`@/domain/views/<feature>`),
    // never through one of the files in it.
    files: ['src/app/**/*.ts', 'src/app/**/*.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/domain/views/*/*'],
              message:
                'Import the views of a feature through its barrel: `@/domain/views/<feature>`.',
            },
          ],
        },
      ],
    },
  },
  {
    // The interface primitives take their look from the app's CSS variables and
    // know nothing of the app: they never import the domain or the app's routes.
    files: [
      'src/lib/ui/**/*.ts',
      'src/lib/ui/**/*.tsx',
      'test/lib/ui/**/*.ts',
      'test/lib/ui/**/*.tsx',
    ],
    rules: {
      'import/no-restricted-paths': [
        'error',
        {
          zones: [
            {
              target: 'src/lib/ui',
              from: ['src/domain', 'src/app'],
              message:
                'lib/ui never imports the app, its domain or its routes.',
            },
            {
              target: 'test/lib/ui',
              from: ['src/domain', 'src/app'],
              message:
                'lib/ui tests never import the app, its domain or its routes.',
            },
          ],
        },
      ],
    },
  },
];
