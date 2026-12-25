# twitter-rss

[![Node CI](https://github.com/book000/twitter-rss/actions/workflows/nodejs-ci.yml/badge.svg)](https://github.com/book000/twitter-rss/actions/workflows/nodejs-ci.yml)
[![Update RSS](https://github.com/book000/twitter-rss/actions/workflows/update-rss.yml/badge.svg)](https://github.com/book000/twitter-rss/actions/workflows/update-rss.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

**twitter-rss** is a TypeScript tool that generates RSS feeds from Twitter (X.com) search results. It uses the Twitter internal API to fetch recent tweets matching your search queries and converts them into standard RSS 2.0 XML feeds, which can be consumed by any RSS reader.

> [!NOTE]
> A Japanese translation of this document is available at [README.ja.md](README.ja.md).

## Features

- **RSS 2.0 feeds from Twitter searches** — Converts Twitter search results into standard RSS XML files readable by any RSS reader.
- **Advanced Twitter query support** — Supports all Twitter advanced search operators (`from:`, `filter:images`, `exclude:retweets`, etc.).
- **Cookie caching** — Keeps authentication cookies for up to 90 days to avoid repeated logins (in CI, in a runner-local state directory, not the Actions cache).
- **Login retry with backoff** — Automatically retries logins on transient failures (HTTP 503 with exponential backoff, error 399 with a fixed 120-second delay).
- **Two-factor authentication (TOTP)** — Supports TOTP-based 2FA via a secret key.
- **Proxy and TLS fingerprint spoofing** — Uses [CycleTLS](https://github.com/Danny-Dasilva/CycleTLS) to spoof TLS fingerprints (JA3) and route requests through an HTTP proxy.
- **Ad filtering** — Automatically removes promoted tweets from results.
- **XSS protection** — All user-generated content is HTML-escaped before being embedded in the RSS output.
- **Docker support** — Includes a `Dockerfile` and `docker-compose.yml` for containerized deployment.
- **GitHub Actions + GitHub Pages** — Automated hourly RSS generation and publishing via GitHub Pages.

## Requirements

- **Node.js** (the version in [`.node-version`](.node-version))
- **pnpm** (the version in `packageManager` of [`package.json`](package.json))
- **Xvfb** (the Docker image and the GitHub Actions workflow start it before running; the current code does not launch a browser itself)
- A Twitter (X.com) account with username/password credentials

> [!WARNING]
> SSO (Single Sign-On) authentication is **not supported** and will not be supported due to technical constraints. You must use a username and password to authenticate.

## Quick Start

### 1. Clone the repository

```bash
git clone https://github.com/book000/twitter-rss.git
cd twitter-rss
```

### 2. Install dependencies

```bash
pnpm install
```

### 3. Configure environment variables

Create a `.env` file in the project root (this file is `.gitignore`-d):

```dotenv
TWITTER_USERNAME=your_twitter_username
TWITTER_PASSWORD=your_twitter_password

# Optional: required if your account uses email verification on login
TWITTER_EMAIL_ADDRESS=your_email@example.com

# Optional: TOTP secret key for 2FA (base32-encoded)
TWITTER_AUTH_CODE_SECRET=YOUR_TOTP_SECRET

# Optional: proxy settings
PROXY_SERVER=http://proxy.example.com:8080
PROXY_USERNAME=proxyuser
PROXY_PASSWORD=proxypass

# Optional: RSS feed language tag (default: ja)
RSS_LANGUAGE=en

# Optional: path to the search words JSON (default: data/searches.json)
SEARCH_WORD_PATH=data/searches.json
```

### 4. Configure search queries

Edit `data/searches.json`. Each key is the RSS filename (without `.xml`) and each value is a Twitter advanced search query:

```json
{
  "my-feed-name": "from:someuser filter:images exclude:retweets",
  "keyword-search": "some keyword -filter:retweets"
}
```

See [Twitter Advanced Search](https://twitter.com/search-advanced) for supported operators.

### 5. Run

Build once, start Xvfb, and then run the tool (`pnpm start` runs the compiled `dist/main.js` and generates the feeds; it does not compile, so run `pnpm build` first):

```bash
Xvfb :99 -ac -screen 0 600x1000x16 &
export DISPLAY=:99
pnpm build
pnpm start
```

RSS XML files are saved to the `output/` directory. An `output/index.html` listing all feeds is also generated.

## Environment Variables

| Variable | Required | Default | Description |
|---|---|---|---|
| `TWITTER_USERNAME` | ✅ | — | Twitter account username |
| `TWITTER_PASSWORD` | ✅ | — | Twitter account password |
| `TWITTER_EMAIL_ADDRESS` | — | — | Email address (required if Twitter prompts for email verification during login) |
| `TWITTER_AUTH_CODE_SECRET` | — | — | TOTP secret key for two-factor authentication |
| `PROXY_SERVER` | — | — | Proxy server URL (`host:port`, `http://host:port`, or `https://host:port`). Used for the login requests only |
| `PROXY_USERNAME` | — | — | Proxy authentication username (applied only when `PROXY_PASSWORD` is also set) |
| `PROXY_PASSWORD` | — | — | Proxy authentication password (applied only when `PROXY_USERNAME` is also set) |
| `RSS_LANGUAGE` | — | `ja` | Language tag embedded in the RSS feed (e.g., `en`, `ja`) |
| `SEARCH_WORD_PATH` | — | `data/searches.json` | Path to the search query configuration file |

## Search Configuration (`data/searches.json`)

The search configuration file is a JSON object where:

- **Key**: The output filename (used as `<filename>.xml`). Special characters, spaces, and path separators are stripped automatically.
- **Value**: The Twitter search query string, including any advanced search operators.

Example:

```json
{
  "my-feed": "from:myaccount filter:images exclude:retweets",
  "breaking-news": "#breakingnews lang:en -filter:retweets"
}
```

Supported Twitter search operators include:

| Operator | Example | Description |
|---|---|---|
| `from:` | `from:username` | Tweets from a specific user |
| `to:` | `to:username` | Tweets directed at a user |
| `filter:images` | `query filter:images` | Tweets containing images |
| `filter:videos` | `query filter:videos` | Tweets containing videos |
| `exclude:retweets` | `query exclude:retweets` | Exclude retweets |
| `lang:` | `query lang:en` | Filter by language |

## Docker

### Using Docker Compose (recommended)

1. Create a `data/` directory and add your `searches.json` (see [Search Configuration](#search-configuration-datasearchesjson)):

   ```bash
   mkdir -p data
   # Create data/searches.json with your queries (see Search Configuration section)
   ```

2. Create a `.env` file with your credentials (see [Environment Variables](#environment-variables)).

3. Start the container:

   ```bash
   docker compose up
   ```

   The container mounts `./data` into `/data` (the image sets `SEARCH_WORD_PATH=/data/searches.json`) and runs Xvfb + x11vnc internally. A VNC server is exposed on port `5910` for debugging.

   The working directory in the image is `/app`, so `output/` and `data/twitter-cookies.json` are written inside the container and are not persisted by the `./data` mount.

### Building the image manually

```bash
docker build -t twitter-rss .
docker run --env-file .env -v "$(pwd)/data:/data" twitter-rss
```

The Docker image is based on [`zenika/alpine-chrome:with-puppeteer-xvfb`](https://github.com/Zenika/alpine-chrome), which bundles Chromium and Xvfb.

## GitHub Actions (Automated RSS Generation)

The repository includes three GitHub Actions workflows:

### `nodejs-ci.yml` — Continuous Integration

Runs on every push to `main`/`master` and on pull requests targeting them. Uses a [reusable workflow template](https://github.com/book000/templates) to lint, test (with a coverage floor) and compile, and builds the Docker image in a separate job. The tests stub HTTP, so CI needs no credentials and never runs the application against Twitter, and the `build` script only compiles (`tsc`); the repository must not define a `generate` script, which the template would run. Feed generation runs in `update-rss.yml`.

### `update-rss.yml` — RSS Update and Deployment

| Trigger | Description |
|---|---|
| `schedule: '0 * * * *'` | Runs every hour at minute 0 |
| `workflow_dispatch` | Manual trigger via GitHub UI |
| `push` to `main`/`master` (`**/*.ts`, `.node-version`, or `update-rss.yml` changed) | Triggered when the sources, the Node.js version, or the workflow change |

**Setup steps:**

1. **Configure repository secrets** in GitHub Settings → Secrets and variables → Actions:

   | Secret | Required | Description |
   |---|---|---|
   | `TWITTER_USERNAME` | ✅ | Twitter username |
   | `TWITTER_PASSWORD` | ✅ | Twitter password |
   | `TWITTER_EMAIL_ADDRESS` | — | Email address for login verification |
   | `TWITTER_AUTH_CODE_SECRET` | — | TOTP secret for 2FA |
   | `PROXY_SERVER` | — | Proxy server URL |
   | `PROXY_USERNAME` | — | Proxy username |
   | `PROXY_PASSWORD` | — | Proxy password |
   | `TWITTER_COOKIES_JSON` | — | Pre-existing cookies JSON (bootstraps the saved session) |
   | `DISCORD_WEBHOOK` | — | Discord webhook URL for failure notifications |

   `RSS_LANGUAGE` and `SEARCH_WORD_PATH` are not passed by the workflow, so the defaults apply (`ja` and the committed `data/searches.json`).

2. **Enable GitHub Pages** in repository Settings → Pages → Source: GitHub Actions.

3. The workflow runs on a **self-hosted runner**. Ensure your runner has the following packages installed (listed in `.github/apt-packages.txt`): `chromium-browser`, `xvfb`, `xauth`, `fonts-noto-cjk`, `libnss3`, and others.

**Cookie caching:**

The session is not stored in the GitHub Actions cache: the cache of a public repository's default branch is readable from fork pull request workflows, so it must not hold credentials. Instead, the workflow copies `data/twitter-cookies.json` to a state directory on the self-hosted runner after each run (even when a later search fails) and restores it before the next one. The directory is `${XDG_STATE_HOME:-$HOME/.local/state}/twitter-rss` of the runner user, with mode `0700` and the file mode `0600`. The workflow also restricts the workspace cookie file to mode `0600` when restoring or bootstrapping it. This assumes a non-ephemeral runner whose home directory persists and that always runs this workflow. If no saved session exists, it falls back to the `TWITTER_COOKIES_JSON` secret to bootstrap the session, then to a fresh login. Cookies are valid for **90 days**, and the workflow refreshes `savedAt` on every run, so the effective expiry is 90 days after the last run that saved the session (successful or not). Saved cookies are also probed once per run with a search request: an HTTP 401 discards them and triggers a fresh login, while any other probe error fails the run.

**Migrating from the Actions cache:**

Merging the workflow change triggers a run immediately, and the first run bootstraps from the secret because no saved session exists yet. Therefore:

1. Revoke the previously cached Twitter session (for example by changing the password or revoking sessions), log in again, and update the `TWITTER_COOKIES_JSON` secret with the new cookies (command below) before or right when merging.
2. Delete the existing caches: `gh cache delete --all --repo <owner>/<repo>`.

A saved session on the runner takes precedence over the `TWITTER_COOKIES_JSON` secret. After rotating the secret, also delete `${XDG_STATE_HOME:-$HOME/.local/state}/twitter-rss/twitter-cookies.json` on the runner, otherwise the new secret is ignored.

To manually update the `TWITTER_COOKIES_JSON` secret after a fresh login:

```bash
gh secret set TWITTER_COOKIES_JSON --body "$(cat data/twitter-cookies.json)"
```

**Failure notifications:**

On failure, the workflow sends a Discord embed message to the configured webhook URL.

### `setup-check.yml` — Setup Check

Runs on pull requests (targeting `main`/`master`) that touch `.node-version`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.github/workflows/update-rss.yml`, or `.github/workflows/setup-check.yml`. Verifies that Node.js and pnpm can be set up the same way as in `update-rss.yml` and that `pnpm install --frozen-lockfile` succeeds. It uses neither secrets nor the self-hosted runner.

## Architecture

```
twitter-rss/
├── src/
│   ├── main.ts                 # Entry point
│   ├── generate.ts             # Orchestration and file I/O
│   ├── feed.ts                 # Pure parsing and rendering (items, RSS XML, index HTML)
│   ├── auth.ts                 # Cookie cache, login and session probe
│   ├── cycletls-fetch.ts       # fetch over CycleTLS
│   ├── retry.ts                # Retry with exponential backoff
│   └── model/
│       └── collect-result.ts   # RSS Item interface definition
├── test/                       # Vitest tests, synthetic fixtures and HTTP stubs
├── data/
│   └── searches.json           # Search query configuration (key: filename, value: query)
├── .github/
│   ├── apt-packages.txt        # apt dependencies for self-hosted runner
│   └── workflows/
│       ├── nodejs-ci.yml       # CI: lint, tests, build, Docker build
│       ├── setup-check.yml     # PR check: Node.js / pnpm setup
│       └── update-rss.yml      # RSS update + GitHub Pages deployment
├── Dockerfile                  # Docker image (zenika/alpine-chrome based)
├── docker-compose.yml          # Docker Compose for local container usage
├── entrypoint.sh               # Docker entrypoint (Xvfb + x11vnc + node dist/main.js)
├── template.html               # HTML template for output/index.html
├── .node-version               # Node.js version used locally and in CI
├── pnpm-workspace.yaml         # pnpm settings
├── tsconfig.json               # TypeScript compiler settings
├── tsconfig.test.json          # Type check of the tests
├── vitest.config.ts            # Test and coverage settings
├── eslint.config.mjs           # ESLint configuration
└── .prettierrc.yml             # Prettier configuration
```

**Data flow:**

1. `generate.ts` reads `data/searches.json` to get search queries.
2. It authenticates with Twitter using saved cookies or fresh login via `@the-convocation/twitter-scraper` (with CycleTLS for TLS fingerprint spoofing).
3. For each query, it calls the Twitter search API via `twitter-openapi-typescript`.
4. Results are mapped to RSS 2.0 `<item>` elements (title = JST timestamp, content = tweet text + media images).
5. XML is written to `output/<filename>.xml` using `fast-xml-parser`.
6. `output/index.html` is generated from `template.html` listing all feeds.

## Development

```bash
# Install dependencies
pnpm install

# Run with hot reload (development)
pnpm dev

# Generate the feeds from the compiled output (run pnpm build first, needs Twitter credentials)
pnpm start

# Compile TypeScript to dist/ (no execution)
pnpm build

# Type-check only (no emit)
pnpm compile:test

# Run the tests with coverage (no credentials or network needed)
pnpm test

# Lint (Prettier + ESLint + TypeScript, runs in parallel)
pnpm lint

# Auto-fix formatting and linting issues
pnpm fix
```

**TypeScript configuration:**

- Strict mode enabled (`strict: true`)
- `noUnusedLocals`, `noUnusedParameters` and `noImplicitReturns` enforced
- `skipLibCheck` is not enabled and must not be added to work around type errors

## Security

- **No SSO**: Only username/password authentication is supported.
- **Credentials**: All secrets are managed via environment variables or `.env` files. Never commit `.env` or `data/twitter-cookies.json`.
- **XSS prevention**: All tweet text and media URLs are HTML-escaped before being embedded in RSS output.
- **Path traversal prevention**: RSS filenames derived from `data/searches.json` keys are sanitized (removes `..`, `/`, `\`, and other dangerous characters).
- **Cookie safety**: Authentication cookies are stored only in `data/twitter-cookies.json` (excluded from Git, mode `0600`) and, in CI, in a `0700` state directory on the self-hosted runner (bootstrapped from the `TWITTER_COOKIES_JSON` secret). They are never stored in GitHub Actions caches or artifacts.

## License

MIT License — Copyright (c) 2023 Tomachi. See [LICENSE](LICENSE) for details.
