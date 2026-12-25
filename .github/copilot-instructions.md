# Copilot review instructions

See `AGENTS.md` for the project overview, commands, structure and conventions. Review pull requests against it, and check the following.

## What to check

- Type safety: no new `any`, unnecessary `as` assertions, or `skipLibCheck`.
- Error handling: no swallowed errors (empty `catch`) or unhandled Promises around scraping, network and file I/O. Error messages are English.
- Secrets: no credentials, cookies, proxy settings or webhook URLs in code, logs or commits (`.env`, `data/twitter-cookies.json`).
- File names: changes to file-name generation or path joining must keep `sanitizeFileName()` intact (no `..` or path separators).
- HTML output: tweet text, URLs, titles and descriptions must be escaped with `escapeHtml()`.
- Tests: bug fixes should add a regression test; tests stub HTTP and third-party packages only, never internal modules, and use synthetic fixtures.
- Docs: environment variable, command, query format, workflow or layout changes must update the matching `README.md` and `README.ja.md` sections; command, workflow and layout changes must also update `AGENTS.md`.

## Do not flag (intentional)

- Coverage is not exhaustive: `vitest.config.ts` sets a floor and excludes `main.ts` (exercised by the subprocess smoke test) and `model/`; the `test.fails` case in `test/cycletls-fetch.test.ts` records a known latent bug (array-form headers).
- `pnpm start` not compiling: it runs the compiled `node dist/main.js` to generate the RSS (needs credentials); compiling is `pnpm build`, which is compile-only and what the shared CI template runs. A `generate` script must not be added, because the template would run it.
- TS imports without `.js` extensions: the package is ESM and internal imports use the `#app/` alias; never add `.js` extensions.
- The 90-day cookie cache (`COOKIE_EXPIRY_DAYS`), and the JA3 / User-Agent coming from different Chrome versions.
- CI targeting both `main` and `master`.
- The contents of `data/searches.json` and Renovate dependency PRs.

## Language

Write review comments in English. Deliverables (code comments, docs, commit messages, PR text) are English; runtime messages are English; `README.ja.md` is the only Japanese translation kept (`data/searches.json` is Japanese operational data).
