<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.

<!-- END:nextjs-agent-rules -->

## Shared files

`src/lib`, `src/utils`, `test/lib` and `test/utils` are byte-identical with the same directories in plumbline's `master`. Nothing inside those four directories is chowdown's own, so a change to any of them is made in plumbline first, merged, and then copied here unchanged. Chowdown never edits those files to fit its own needs; it imports and uses them. Everything else in the repository, including `src/app`, `src/domain` and the chowdown-specific parts of the tests, is chowdown's own. Check the copy with `diff -r` against plumbline's archive at that commit (`git archive <commit> packages/web/src/lib packages/web/src/utils packages/web/test/lib packages/web/test/utils`).

The generic interface primitives are `src/lib/ui` (`base/`, `app/` and `icons.tsx`), imported through the barrel `@/lib/ui`. Their colours come from the `--color-*` variables in `src/app/globals.css`, so a primitive that looks different from the app's own design stays as a view in `src/domain/views/<feature>` rather than changing the primitive. There is no `src/components`: the app's views live in `src/domain/views/<feature>` (`api`, `images`, `landing`, `recipes`, `site`), each folder with a barrel `index.ts` that does not re-export another feature's views. Views may import module barrels and workflow types. Modules and workflows never import a view. The files that this file lists as byte-identical with the sibling apps stay at their current paths.

## MCP registry listing

`server.json` is the listing of the MCP server in the official MCP Registry (`io.github.mridang/chowdown`). It is published once, by hand, with `mcp-publisher` (the official binary from the `modelcontextprotocol/registry` GitHub releases; the `mcp-publisher` package on npm is an unrelated tool). It is not published on deploy: the registry only stores where the server is, clients read the tools from `/mcp` itself, and a published version can never be changed.

Keep it in step with the server. Its `version` must equal `version` in `package.json` and `SERVER_VERSION` in `src/lib/mcp/server-info.ts`, and its title, website, icons and endpoint must match `src/lib/site.ts` and `server-info.ts`. Its description may not be longer than 100 characters. `test/lib/mcp/server-info.test.ts` fails when any of these drift.

Run `mcp-publisher validate` after editing it. Publish again only when the listing itself changes (the description, title, icons or endpoint), and give that publication a new version, for example the prerelease `0.1.0-1` when the app's version has not moved. A prerelease would fail the version check above, so change the check in the same commit.

## Tailwind

Tailwind 4 no longer gives `<button>` the pointer cursor, so the base layer of the app's stylesheet carries one rule that does (buttons, `summary`, `select`, `[role='button']` and button-like inputs, never disabled ones). Keep it, and keep it identical across the apps. Do not add `cursor-pointer` to individual buttons to work around its absence, and do not restyle a link or a button to fake the other: use `<a>` or `<Link>` when the click goes to a URL, and `<button>` when it acts on the current page.

## HTTP API

`openapi.json` at the repository root describes exactly the REST contract under `/api` and nothing else (OAuth, sign-in, `/mcp`, `/health`, `/img` and `/csp/reports` stay outside it). It is written by hand. `test/openapi.test.ts` fails when it drifts from the route files, so a new or changed route, body, query parameter or status code changes `openapi.json` in the same commit. Everything that is not a resource lives at the root, never under `/api`; errors under `/api` are always `application/problem+json` built with `problems`.

## Domain layout

`src/domain` holds independent modules, workflows and one composition root.

```text
src/domain/
  modules/<word>/   one folder per subject (model, schema, repository, service, ports, index)
  workflows/        one file per action that changes state in two or more modules
  views/<feature>/  React views, each folder with a barrel
  pure/             libraries with no state and no tables that modules may import (http, images, crypto, formats, signin)
  db/               the Drizzle client and the combined schema
  services.ts       the composition root
```

- The `session` module owns the Better Auth sign-in tables (`user`, `session`, `account`, `verification` and `jwks`) and ends a person's sessions. `identity` keeps the app's own profile table and no longer holds sign-in tables. The stateless sign-in helpers (the cross-site guard, the sign-in flow state and the auth server factory) live in `src/domain/pure/signin`, not in a module, because they hold no state and no tables.
- A module imports only its own files, `@/lib`, `@/utils` and `@/domain/pure`. It never imports another module, a workflow, a view, the database client, `services.ts` or `@/app`. What it needs from another subject is a port: a small interface in its own `ports.ts`, passed to its constructor and satisfied in `services.ts`. ESLint enforces this, and the list of modules is `MODULES` in `eslint.config.mjs` (eight today: budget, drive, favourites, identity, oauth, recipes, search and session).
- A module reads and writes only its own tables. A read that joins tables of two modules cannot change without a schema change, so it lives in a workflow as a documented read model.
- A workflow has a verb-phrase name, takes module services as arguments, holds no state and no rules, and imports no repository, schema or database client. The exception is the read-model workflows (`read-recipe-page`, `account-eraser`, `forget-recipe`, `store-embedding`, `prune-embeddings`, `prune-orphan-embeddings`), whose SQL spans tables of several modules in one atomic batch. Only `src/app` and other workflows import a workflow.
- Entry points (routes, pages, the MCP endpoint) get services from `services()` in `@/domain/services`. Nothing in `src/domain/modules` or `src/domain/workflows` imports `@/app`.
- Nothing else sits directly under `src/domain` besides `modules/`, `workflows/`, `views/`, `pure/`, `db/`, `mcp/` and `services.ts`. HTTP glue that reads the request or the session (the sign-in and Drive callbacks, the shell user, the `/img` access check, the account-deleted tidy-up, `app-health.ts`) lives next to its route in `src/app` (`_auth/` for the shared auth glue), and `worker-extras.ts` sits beside `src/worker.ts`.
- Views are not part of a module. They may import module barrels and workflow types. Modules and workflows never import a view. A few views import brand and font files from `@/app`: that is a listed exception.
- Every module has the same files: `index.ts`, `service.ts`, `model.ts`, `ports.ts`, plus `schema.ts` and `repository.ts` when it owns tables. Nothing else: stateless helpers shared with views, routes or other code go to `src/domain/pure`, the rest becomes a class in `service.ts` or `repository.ts`, constants and types go to `model.ts`. Tests mirror the same file set. Every file has `@packageDocumentation`, every class, method, type and exported constant has TSDoc, and function bodies carry no comments beyond one line for a non-obvious reason.
- `src/domain/modules/**` and `src/domain/workflows/**` export classes, types and constants only: no `export function`, no exported arrow or function-expression constants, no helper bags. A workflow is a class with one public method. ESLint enforces it with `no-restricted-syntax`.
- Services and repositories are classes with constructor injection and `readonly` fields. Platform behaviour sits behind an interface. Tests pass small real implementations of a port, never mocks.
