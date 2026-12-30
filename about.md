---
layout: page
class: 'page-template'
title: About
permalink: /about/
navigation: True
description: Who writes colinframe.com, and how the site is put together.
---

<!-- ===================================================================
     STUB - replace this comment with your own paragraphs before merging.

     This is the page a reader lands on after finishing a post and
     wondering who wrote it, so it wants to answer that first. A few
     things worth covering, in whatever order suits:

       - who you are, and where (Glasgow)
       - what you do for work, roughly
       - what this blog is for, and what tends to show up on it:
         attention, cycling, books, film, and whatever else
       - how to get in touch, if you want to be gettable

     Keep it short. The old page managed it in one line, and the
     colophon below takes care of the technical half - so this part can
     stay about you rather than the stack.

     The section below is factual and checked, so it can stand as it is.
     =================================================================== -->

## How this site is made

{{ site.posts | size }} posts since {{ site.posts.last.date | date: '%B %Y' }},
written in [iA Writer](https://ia.net/writer) and published through a
[Micropub](https://micropub.spec.indieweb.org) endpoint running on a Cloudflare
Worker, which commits each draft straight into the repository.

The site itself is [Jekyll](https://jekyllrb.com), on a theme descended from
Ghost's Casper by way of [Jasper2](https://github.com/jekyller/jasper2). A
GitHub Action rebuilds and deploys it to GitHub Pages on every push. The
[source is public](https://github.com/colinframe/colinframe.com).

What it does not do is more interesting than what it does. There is no
analytics, no tracking and nothing loaded from a third party — the only thing
your browser fetches from anyone else is a link you chose to click. There are
no webfonts: the interface uses whatever sans-serif your system already has,
and the writing is set in Georgia. The styling is a single CSS file, edited by
hand, with no build step or preprocessor between what is written and what is
served. The only JavaScript is a few lines that draw the reading-progress bar
at the top of a post.

None of that is minimalism for its own sake. A page that loads nothing extra is
faster, works when things fail, and does not quietly report back on the person
reading it — which seems the least a blog that keeps going on about attention
ought to manage.

The [previous version of this page](/about/old/) is still here, unchanged. It
is a decade or so old and the stylesheets have `ie6.css` sitting next to
`ie7.css`, which dates it better than anything I could write.
