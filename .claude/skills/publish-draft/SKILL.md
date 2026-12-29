---
name: publish-draft
description: >-
  Take a draft post from _drafts/ to published on colinframe.com - tagging it,
  fixing up the micropub front matter, fitting the cover image to the theme's
  crops, verifying the build and opening a PR. Use this whenever a new draft
  appears in _drafts/ or the user mentions a new draft post, asks to publish or
  tag one, asks whether one is ready to publish, asks for image or cover tweaks
  on a post, or just says something like "there's a new post up" or "another
  one's ready" - the draft arrives from iA Writer through the micropub worker
  and always needs the same handful of fixes, so reach for this even when the
  request sounds like only one small part of it.
---

# Publishing a draft

Drafts arrive in `_drafts/` by way of the Cloudflare micropub worker, written
in iA Writer and pushed straight to `master` with the cover upload as a
separate commit just before. They always need the same work: the worker leaves
its own front matter behind, never sets tags, and uploads whatever the camera
or the download gave it, which has been as much as 3.9 MB.

None of that is hard. What makes it worth a skill is that the failure modes
are quiet — a post that builds fine but points at a deleted image, a cover
whose crop eats the words on a sign, a commit that looks right in the working
tree and isn't. The steps below are mostly about catching those.

## What the user is asking for

Read the request before deciding how far to go. Three shapes come up:

- **"Tag it and check it's ready"** — do steps 1 to 4, report, and stop. Leave
  the post in `_drafts/`. Ask before publishing.
- **"Publish it"** / **"it's ready for publishing and image tweaks"** — the
  whole thing, ending in a PR.
- **"Ship it"** — merge the PR too, then watch the deploy to green.

When in doubt do the work up to the PR and ask before merging. Opening a PR is
cheap and reversible; merging publishes to the live site.

## 1. Find it and branch

```sh
git checkout master && git fetch origin && git reset --hard origin/master
git ls-tree -r --name-only HEAD -- _drafts/
git log --oneline -5          # the cover upload is usually the commit before
git checkout -b claude/<short-topic>
```

Read the draft in full before touching it. The body tells you the tags, and
sometimes it tells you something about the cover — a post about shutting a
service down wants the sign to be legible, a list post does not care so much.

## 2. Front matter

The worker writes three fields Jekyll has no use for. Remove them:

```yaml
type: entry
post-status: draft
client_id: 'https://ia.net/writer'
```

Add `tags:` directly after `date:`, which is where every other post has it.
What should be left matches the published posts field for field:

```yaml
---
navigation: true
class: post-template
layout: post
current: post
cover: https://www.colinframe.com/images/posts/<file>
title: <title>
date: '<iso timestamp>'
tags: [primary, secondary]
---
```

Leave the body alone unless asked. Smart quotes, em dashes and absolute
`https://www.colinframe.com/...` internal links are how iA Writer writes and
how the existing posts read — they are the author's voice, not defects.

One thing that *looks* like a defect and isn't: iA Writer writes `&amp;` into
query strings in link targets. That is correct HTML, not double escaping. A
browser resolves it to a plain `&`. Check it by reading `a.href` off the
rendered page rather than by eyeballing the markup, and leave it.

## 3. Tags

The vocabulary lives in `_data/tags.yml`, and the comment at the top of that
file is the authority. The parts that bite:

- **The first tag is the primary tag.** It sets the label on every card, and
  it is what the Read Next card is keyed on.
- **A primary tag needs at least two posts** or the post gets no Read Next
  card at all. Check before committing to one.
- Introducing a tag means adding an entry to `_data/tags.yml` with a `name`,
  a one-line `description` (it becomes the tag page's meta description) and
  `cover: False`.

Choosing the primary tag is a judgement about where the post's centre of
gravity sits, not about which word appears most. Two worked examples:

- *Closing down Daily Intention* is about the cost of running a service and
  what to build instead; the attention practice is one paragraph. Primary
  `work`, secondary `attention`. The payoff is that its Read Next picks up
  *An experiment in intentionality, two years in* — the post it answers.
- *2026 in Feature Films* got `film` rather than being split across
  `film` and `technology`: a list post is about its subject, full stop.

Say out loud which Read Next set each candidate primary would produce. That
usually settles it, because it is the concrete consequence.

The nav in `_includes/navigation.html` is a curated set, not the top tags by
count — `technology` has six posts and is not in it. Adding to it is a
separate decision; raise it, don't assume it. If you do add one, note that a
fifth item overflows the nav's scroll track at a 320px viewport.

## 4. The cover

The convention that actually holds is **2000px wide**: 22 of the 25 published
covers are, the exceptions being legacy ones from the old Ghost site. Weight
is not a convention and should not be forced into one — it follows from the
picture. Flat graphics land tiny on their own (the LoveFrom wordmark is 12 KB,
the iA Writer screenshot 6 KB) while dense photographs run from 100 KB to
over 500 KB.

So treat `--target-kb` as a ceiling for a busy photograph rather than a number
to hit. The default of 160 is calibrated against the two most recent covers;
a graphic will come in well under it without being told to.

Uploads arrive far above any of this — 3.9 MB and 537 KB are both real.

Covers are `background-size: cover` divs, and the boxes run from about
**1.03:1** (post hero on a 360px phone) to **2.28:1** (the featured card at
the top of the home page on desktop). The same picture is therefore cropped a
dozen ways, always from the centre. Whether that matters depends entirely on
whether the part carrying the meaning survives.

Work it in this order:

```sh
# 1. What is the subject, in source pixels?
ruby .claude/skills/publish-draft/scripts/measure_subject.rb \
    images/posts/<upload> --mode warm      # light | dark | warm

# 2. Diagnose first - does it survive the extreme crops?
ruby .claude/skills/publish-draft/scripts/fit_cover.rb \
    images/posts/<upload> --subject <ink box> --frame <outline box> --dry-run

# 3. Then act on what it said. Add --center only if it asked for it.
ruby .claude/skills/publish-draft/scripts/fit_cover.rb \
    images/posts/<upload> images/posts/<stem>.webp \
    --subject <ink box> --frame <outline box>
```

`--center` declines when the subject already fits, because equalising
margins the crop was never going to reach shrinks the frame for nothing and
can break the other constraint. Don't reach for it by reflex — read the
diagnosis.

**Pass the right box to `--subject`.** It is the part that must not be
clipped — the lettering, the title type — not the generous outline. A cover
crop is *supposed* to trim a sign's paper border; treating that as failure
tells you a fix is impossible when recentring would have worked. `--frame`
takes the generous outline and reports it without counting it as a failure,
which is what makes the two useful together.

Three remedies, in increasing order of intervention:

1. **Nothing.** The crop trims border only. Most covers.
2. **Recentre** (`--center`). The subject sits off-centre, so a wide crop
   spends itself on one edge instead of both. Trimming dead frame off the
   longer margin fixes it and invents no pixels. This is what *Closing down
   Daily Intention* needed: the sign sat high, so the desktop card cut five
   pixels into the tops of the letters in SORRY.
3. **Compose onto a 2:1 canvas** over a blurred, darkened enlargement of the
   source. For a source too small to fill the frame (the Project Hail Mary
   jacket, the 640×360 short-films grab) or one the first two cannot save.
   This does invent pixels, so say so in the PR.

If the filename extension changes, the `cover:` line has to change with it and
the old file has to go:

```sh
git rm images/posts/<old>.jpg
git add images/posts/<stem>.webp
```

One trap worth knowing before you reach for `convert` yourself: **ImageMagick
6's `-quality` is a no-op for WEBP.** It fails silently, so a cover encoded
"at quality 84" is really at libwebp's default. `fit_cover.rb` sets the weight
with `webp:target-size` instead, which is a better fit anyway — the site
convention is a file size, not a quality number. Don't change it back.

## 5. Move it, and mind the index

```sh
git add _posts/... _drafts/...        # stage the front-matter edit FIRST
git mv _drafts/<file> _posts/<file>
```

**`git mv` stages the index version of a file, not the working-tree version.**
If the front-matter edit is unstaged when you run it, the move silently
overwrites that edit in the index. The commit then carries the *original*
front matter under the new path — no tags, worker fields intact, `cover:`
pointing at the file the same commit deleted — while the working tree still
looks correct. This has happened. It got as far as a pushed PR.

Two habits make it impossible to repeat:

```sh
git status --porcelain        # expect empty after committing
git diff HEAD --stat          # expect empty BEFORE you build
```

Build and verify from the committed tree, not the working tree. If
`git diff HEAD` is empty the two are the same thing; if it isn't, you are
about to verify something you are not shipping.

## 6. Build and verify

```sh
bundle exec jekyll build --destination /tmp/.../after
```

`--drafts` renders a draft in place, which is how you preview before step 5.
The deploy workflow runs plain `bundle exec jekyll build` on pushes to
`master` only, so **a PR branch shows zero checks — that is expected, not a
failure.**

For a before/after comparison, build the previous commit in a worktree:

```sh
git worktree add -q --detach /tmp/.../before <sha-before-the-post>
(cd /tmp/.../before && bundle exec jekyll build --destination /tmp/.../_before)
```

Then:

```sh
ruby .claude/skills/publish-draft/scripts/verify_post.rb \
    --site /tmp/.../after --slug <slug> --baseline /tmp/.../_before \
    --expect-tags work,attention --old-asset <replaced-upload>.jpg

node .claude/skills/publish-draft/scripts/check_crops.js \
    --site /tmp/.../after --slug <slug> --tag <primary> \
    --cover 2000x1294 \
    --zone <ink>:lettering --zone <outline>:whole-sign
```

Both exit non-zero on a real failure, so they can gate a commit.
`verify_post.rb` covers counts, the meta block, `og:` and JSON-LD, the Read
Next set and footer count, body structure, and stale references to a replaced
image. `check_crops.js` measures the real boxes out of the DOM at eight
viewports across three placements — 24 crops — rather than trusting the
ratios quoted above.

Then look at it. Screenshot the featured card and the 360px hero and actually
read them; the scripts catch arithmetic, not whether a crop looks cramped.

What you cannot check: **outbound links**. This environment cannot reach
letterboxd.com, unsplash.com, boxd.it or the user's own domain.
`verify_post.rb` lists them so they can be eyeballed. Say plainly that they
were not verified rather than implying they were.

## 7. Commit, PR, and what to leave out

Commit messages explain the judgement, not the mechanics — which tag is
primary and why, what the cover needed and what the measurement showed.

The PR body carries the numbers: a before/after counts table, the crop result
("24 crops, the lettering whole in all 24"), and a **"Not in this PR"**
section. That last section matters. These keep coming up and are the author's
call, not yours:

- **A `description:`.** Excerpts cut mid-phrase. The field only works once the
  open PR for it is merged, and the copy is voice-bearing — offer, don't write
  it unasked.
- **Nav changes.** Raise it; don't assume it.
- **Link checking.** Name the hosts that could not be reached.

Do not touch the prose, retitle the post, or add tags beyond what the content
supports. If something about the draft seems off — a dead link, a cover that
contradicts something the author said earlier about not using film posters —
say it in one line and carry on.

## Scripts

| script | does |
|---|---|
| `scripts/measure_subject.rb` | finds the subject and ink boxes in an upload, with an ASCII sketch to check it by eye |
| `scripts/fit_cover.rb` | resizes and re-encodes to the site convention; with `--subject`/`--center`, diagnoses and fixes an off-centre crop |
| `scripts/check_crops.js` | measures every crop the theme applies and reports which zones survive |
| `scripts/verify_post.rb` | compares two builds and checks the post's metadata, Read Next, body and stale asset references |

Run each with `--help` or read its header comment. They take arguments rather
than hard-coding a post, so they are worth reaching for on any cover work, not
only on a new draft.

Three are Ruby, and deliberately so: Ruby is already a hard requirement here —
you cannot build the site without it — whereas anything else would be a second
runtime the repo needs but never declares. They use the standard library only
and shell out to ImageMagick, so nothing enters the `Gemfile` and CI installs
nothing extra on deploy.

`check_crops.js` stays JavaScript because it drives Playwright, which is the
whole point of it: the crop ratios quoted above are measured out of a real
browser's DOM rather than assumed. That is worth more than having one language.

The pixel analysis in `measure_subject.rb` runs on a 600px copy, which is why
it needs no numeric library. That is not a corner cut: measured on both covers
in `images/posts`, going from full resolution down to 600px moves the detected
box by about ten source pixels, and the question it answers is only ever
whether a crop clears the subject by tens of pixels.
