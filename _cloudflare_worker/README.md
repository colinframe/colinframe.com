# Micropub endpoint

A Cloudflare Worker that accepts [Micropub](https://micropub.spec.indieweb.org/) requests
and commits the resulting posts straight into this repository. Publishing a post from an
IndieWeb client writes a Markdown file to `_posts/` on the repository's default branch,
which triggers the GitHub Pages build like any other commit.

Built on [`@benjifs/micropub`](https://www.npmjs.com/package/@benjifs/micropub) and
[`@benjifs/github-store`](https://www.npmjs.com/package/@benjifs/github-store). All the
site-specific behaviour lives in `src/index.js`; there is no framework and no router
beyond a pathname check.

## Routes

| Path | What it does |
| --- | --- |
| `/micropub` | The Micropub endpoint. Creates posts in `_posts/`. |
| `/micropub?q=config` | Returns the media endpoint URL. Answered before any token check — see below. |
| `/media` | The media endpoint. Uploads land in `images/posts/`. |
| anything else | 404 |

Authentication is IndieAuth: the worker verifies tokens against `TOKEN_ENDPOINT` and
checks them against `ME`.

## Configuration

Non-secret values are in `wrangler.toml` under `[vars]`:

- `GITHUB_USER`, `GITHUB_REPO` — where posts are committed
- `ME` — the identity URL tokens must be issued for
- `TOKEN_ENDPOINT` — the IndieAuth token endpoint

The GitHub token is a secret and is not in the repository:

```sh
wrangler secret put GITHUB_TOKEN
```

It needs write access to the contents of the target repository, and nothing else.

## What the worker does to a post

`@benjifs/micropub` produces generic Markdown with minimal front matter. This site runs
Jasper2, which expects more, so the worker rewrites each file on its way to GitHub. For
every new post it:

- injects `navigation: true`, `class: post-template`, `layout: post` and `current: post`
- lifts the first image into a `cover:` field, if that image is the first thing in the
  body, and removes it from the body so it is not rendered twice
- strips a leading `# Heading`, since the title is already in the front matter
- prefixes the filename with `YYYY-MM-DD-` if the client did not, which Jekyll requires

## How that rewriting is implemented

This is the part worth knowing about before changing anything.

`@benjifs/github-store` does not expose a hook for altering content before it is
committed, so `getMicropub()` wraps `globalThis.fetch` and edits requests to
`api.github.com` in flight. The wrapper does three things: it decodes `%2F` back to `/`
in paths, adds a `User-Agent` header (the GitHub API rejects requests without one), and
on `PUT`/`POST` it base64-decodes the file content, applies the transformations above,
and re-encodes it. The encode and decode helpers go through `TextEncoder`/`TextDecoder`
rather than bare `atob`/`btoa`, so non-ASCII characters in a post survive the round trip.

It works, but it is a monkey patch on a global, and it is worth being honest about the
consequences:

- `getMicropub()` runs on every request and captures whatever `globalThis.fetch` happens
  to be at the time, so each request adds another layer to the wrapper chain for the
  lifetime of that isolate. The layers are individually harmless — the URL fix and the
  header are idempotent, and the front-matter injection is guarded by a
  `navigation: true` check that stops it applying twice — but the nesting is unbounded.
- The injection is skipped silently if the request body fails to parse. The error is
  logged and the original body goes through unchanged, which means a malformed post can
  reach the repository without its Jekyll front matter.
- The media endpoint URL in the `q=config` response is hardcoded to the `workers.dev`
  hostname rather than derived from the incoming request. If the worker ever moves to the
  custom domain sketched out in `wrangler.toml`, that value needs updating by hand.
- `q=config` is answered before the token is checked. The Micropub spec expects queries
  to carry an access token, so this is a deliberate shortcut rather than spec-compliant
  behaviour. It leaks nothing beyond the media endpoint URL, which is public anyway, but
  a stricter client may not expect it.

If this needs real work rather than a tweak, moving the transformations into a store
wrapper that implements the same interface as `GitHubStore` would get rid of the global
patch entirely.

## Local development

```sh
npm install
wrangler dev
```

`wrangler dev` serves on `http://localhost:8787/`. There is no UI — the endpoints only
answer Micropub requests, so test with a Micropub client or with `curl`.

Local runs read secrets from a `.dev.vars` file rather than from the deployed secrets;
it is gitignored. If you put a working `GITHUB_TOKEN` in it, test posts are committed to
the real repository, so point `GITHUB_REPO` at a scratch repo first.

## Deploying

```sh
wrangler deploy
```
