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

## Publishing a draft

Posts are written in iA Writer and pushed to `_drafts/` by the micropub
worker, with the cover upload as a separate commit just before. Jekyll
does not build `_drafts/`, so nothing is live until the file moves to
`_posts/`.

Each one needs the same handful of fixes: the worker leaves three fields
of its own behind, it has no way to know the tags, and the cover arrives
at whatever size the camera or the download gave it — 3.9 MB in one
case, against a convention of 2000px wide that 22 of the 25 published
covers follow.

Those steps are written down in `.claude/skills/publish-draft/`, along
with the reasoning behind the fiddly ones: how the primary tag decides
which posts show up in the Read Next card, and why a cover has to be
checked against crops ranging from 1.03:1 on a phone hero to 2.28:1 on
the featured card. It is a skill, so Claude Code picks it up on its own,
but the file is just Markdown and worth reading before publishing one by
hand.

Four scripts sit alongside it and are useful on their own for any cover
work. Three are Ruby, using the standard library and ImageMagick, so they
add nothing to the `Gemfile`. The fourth drives Playwright through Node,
because it measures the crop boxes out of a real browser rather than
trusting the numbers above.

## Stylesheets

One file, `assets/css/screen.css`, linked in `_layouts/default.html`.
It carries Casper's variables, reset and theme as sections 1 to 12, and
the local additions after that, all listed in the table of contents at
the top.

It was built by PostCSS until December 2026. The chain inlined one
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
| `.claude/skills/` | How to publish a draft, and the scripts that check it |
| `_archive/` | Kept for reference, excluded from the build |
