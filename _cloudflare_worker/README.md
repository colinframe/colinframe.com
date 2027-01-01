# Micropub endpoint

A Cloudflare Worker that accepts [Micropub](https://micropub.spec.indieweb.org/) requests
and commits the resulting posts straight into this repository. Publishing a post from an
IndieWeb client writes a Markdown file to `_drafts/` on the repository's default branch.

`_drafts/` is deliberate: the site is built without `--drafts`, so a post arriving from a
client does not go live. Publishing means moving the file into `_posts/` by hand, which is
the point at which the front matter gets a proper look.

Built on [`@benjifs/micropub`](https://www.npmjs.com/package/@benjifs/micropub) and
[`@benjifs/github-store`](https://www.npmjs.com/package/@benjifs/github-store). All the
site-specific behaviour lives in `src/index.js`; there is no framework and no router
beyond a pathname check.

## Routes

| Path | What it does |
| --- | --- |
| `/micropub` | The Micropub endpoint. Creates posts in `_drafts/`. |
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
- lifts a line of hashtags into `tags:` — see below
- adds `tags: [uncategorised]` when the post has no tags at all — see below
- prefixes the filename with `YYYY-MM-DD-` if the client did not, which Jekyll requires

### Tags

The library maps Micropub's `category` property to `tags:` on its own, so a client that
sends categories needs nothing from the worker. iA Writer sends none, which is how posts
were arriving with no `tags:` line at all.

That matters more than it looks. The first tag in the list is the post's primary tag: it
labels the post's card, places the post on `/tag/<name>/`, and makes it eligible to turn
up in another post's Read Next footer. A post with no tags still builds and still looks
almost right, so the gap is easy to miss — one very nearly went out untagged.

So there are two ways a post gets tagged, and a net underneath.

**Type them at the top of the draft.** A line of hashtags at the start of the body
becomes the `tags:` list, in the order written:

```
#work #attention

![](https://www.colinframe.com/images/posts/a-cover.jpg)

About a month ago I finally closed down Daily Intention.
```

becomes `tags: [work, attention]`, with `work` as the primary tag, and the line is
removed from the body. Commas between them are fine. They are lower-cased and
de-duplicated. The tag line, the cover image and a leading `# Heading` can appear in any
order at the top of the draft — the worker takes whichever it finds before deciding where
the post actually begins.

A hashtag only counts when the run of them is the whole line, so a sentence that happens
to open with one is left alone. Note the distinction from a heading: `# Heading` needs the
space after the `#`, a `#hashtag` needs a word character, and no line can be read as both.

**Or send Micropub categories,** if the client supports them. Those win over a hashtag
line, which is still removed from the body either way — it was typed as metadata, not
prose.

**Failing both,** the worker falls back to a sentinel. `tags: [uncategorised]` is a
visible line in the draft asking to be replaced, and if one ever does slip through, the
card reads UNCATEGORISED rather than showing nothing. `_data/tags.yml` carries a matching
entry so that page is not bare.

Nothing validates the tags against `_data/tags.yml`. A typo makes a new tag page holding
one post, which is visible and cheap to fix; checking would mean another GitHub read on
every publish.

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

## Tests

```sh
npm install
npm test
```

`node --test`, no test framework. The transformations live in an exported
`transformPost()` rather than inside the `fetch` wrapper, so they can be exercised as a
pure function: front matter in, front matter out. Worth extending rather than replacing
if the rewriting grows — this is a class of bug that fails quietly.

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
