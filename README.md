# colinframe.com

A [Jekyll](https://jekyllrb.com) blog on the [Jasper2](https://github.com/jekyller/jasper2)
theme, a port of Ghost's Casper 2.x. Published to GitHub Pages by
`.github/workflows/jekyll.yml` on every push to `master`.

## Running it locally

```sh
bundle install
bundle exec jekyll serve
```

That is the whole build. There is no asset pipeline: `assets/css/` is
served to the browser as written.

## Stylesheets

Two files, linked in `_layouts/default.html`:

| File | What it holds |
| --- | --- |
| `assets/css/screen.css` | Casper's variables, reset and the whole theme |
| `assets/css/screen.edited.css` | Local changes on top of it |

These were built by PostCSS until December 2026. The chain inlined one
`@import`, substituted custom properties, added vendor prefixes and
minified — in exchange for five npm packages, seventy-odd in the tree,
a CI step and a steady drip of dependency PRs. Measured, it was saving
about 2.6 KB gzipped on a home page that ships 5 MB of images, so the
sources are now served directly and the prefixes are maintained by
hand. The header of `screen.css` says which ones are there and what
browser set they assume.

If you add a property that needs a prefix, check
[caniuse](https://caniuse.com) and write it in.

## Layout

| Path | What it is |
| --- | --- |
| `_posts/` | Published posts |
| `_drafts/` | Unpublished drafts, where the micropub worker writes new posts |
| `_data/tags.yml` | Display name and description for each tag |
| `_plugins/` | Tag page generator, author page generator, `capitalizeall` filter |
| `assets/css/` | Stylesheets, served as written |
| `_cloudflare_worker/` | Micropub endpoint that commits posts to this repo |
| `_archive/` | Kept for reference, excluded from the build |
