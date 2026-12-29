#!/usr/bin/env python3
"""Check a built site for the things publishing a post is supposed to change.

Run it once on a build of master to get a baseline, then on a build with the
post in _posts, and it reports both sets side by side. Numbers that move the
wrong way - a feed that did not grow, a sitemap that gained more URLs than
expected - are the cheapest way to catch a post that built but did not land
properly.

  python3 verify_post.py --site BUILD --slug my-post [--baseline BUILD]
                         [--expect-tags work,attention] [--old-asset name.jpg]

Exit status is 1 if a check fails outright (post missing, stale asset
reference, tags not as expected), so it can gate a commit.
"""
import argparse
import json
import os
import re
import sys


def read(path):
    with open(path, encoding="utf-8") as fh:
        return fh.read()


def survey(site, slug):
    """Collect everything worth comparing from one build."""
    s = {"pages": 0, "feed": 0, "sitemap": 0, "pagination": [], "post": None}

    for root, _, files in os.walk(site):
        s["pages"] += sum(1 for f in files if f.endswith(".html"))

    feed = os.path.join(site, "feed.xml")
    if os.path.exists(feed):
        s["feed"] = len(re.findall(r"<entry>", read(feed)))

    sm = os.path.join(site, "sitemap.xml")
    if os.path.exists(sm):
        s["sitemap"] = len(re.findall(r"<loc>", read(sm)))

    page = os.path.join(site, "index.html")
    n = 1
    while os.path.exists(page):
        s["pagination"].append(read(page).count('class="post-card-title"'))
        n += 1
        page = os.path.join(site, f"page{n}", "index.html")

    post = os.path.join(site, slug + ".html")
    if not os.path.exists(post):
        return s

    h = read(post)
    p = {"html": h}

    meta = re.search(r'<section class="post-full-meta">(.*?)</section>',
                     h, re.S)
    if meta:
        p["meta"] = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", meta.group(1))
                           ).strip()
    p["tag_links"] = re.findall(r"<a href='/tag/([a-z0-9-]+)/'>", h)

    ld = re.search(r'<script type="application/ld\+json">(.*?)</script>',
                   h, re.S)
    if ld:
        try:
            d = json.loads(ld.group(1))
            p["jsonld_type"] = d.get("@type")
            p["keywords"] = d.get("keywords")
            img = d.get("image")
            p["jsonld_image"] = (img or {}).get("url", "").rsplit("/", 1)[-1] \
                if isinstance(img, dict) else img
        except json.JSONDecodeError:
            p["jsonld_type"] = "UNPARSEABLE"

    og = re.search(r'<meta property="og:image" content="([^"]+)"', h)
    p["og_image"] = og.group(1).rsplit("/", 1)[-1] if og else None
    ogt = re.search(r'<meta property="og:type" content="([^"]+)"', h)
    p["og_type"] = ogt.group(1) if ogt else None
    can = re.search(r'<link rel="canonical" href="([^"]+)"', h)
    p["canonical"] = can.group(1) if can else None

    rn = re.search(r'<aside class="read-next[^"]*">.*?</aside>', h, re.S)
    if rn:
        p["read_next"] = re.findall(r'<li><a href="([^"]+)"', rn.group(0))
        foot = re.search(r"See all (\d+) posts", rn.group(0))
        p["read_next_count"] = int(foot.group(1)) if foot else None
    else:
        p["read_next"] = None

    body = re.search(r'<section class="post-full-content">(.*?)</section>',
                     h, re.S)
    if body:
        b = body.group(1)
        p["body"] = {
            "paragraphs": b.count("<p>"), "list_items": b.count("<li>"),
            "blockquotes": b.count("<blockquote>"),
            "links": len(re.findall(r"<a href=", b)),
            "hrefs": re.findall(r'<a href="(https?://[^"]+)"', b),
        }
    s["post"] = p
    return s


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--site", required=True)
    ap.add_argument("--slug", required=True)
    ap.add_argument("--baseline")
    ap.add_argument("--expect-tags",
                    help="comma separated, primary first")
    ap.add_argument("--old-asset",
                    help="filename of a replaced cover; fails if still "
                         "referenced anywhere in the build")
    a = ap.parse_args()

    now = survey(a.site, a.slug)
    fails = []

    if a.baseline:
        was = survey(a.baseline, a.slug)
        print("counts            before   after")
        for k in ("pages", "feed", "sitemap"):
            print(f"  {k:<14} {was[k]:>6}  {now[k]:>6}"
                  f"   {now[k] - was[k]:+d}")
        print(f"  {'pagination':<14} "
              f"{'/'.join(map(str, was['pagination'])):>6}  "
              f"{'/'.join(map(str, now['pagination'])):>6}")
    else:
        print(f"counts  pages {now['pages']}  feed {now['feed']}  "
              f"sitemap {now['sitemap']}  "
              f"pagination {'/'.join(map(str, now['pagination']))}")

    p = now["post"]
    if not p:
        print(f"\nFAIL: /{a.slug} is not in the build")
        sys.exit(1)

    print(f"\npost /{a.slug}")
    print(f"  meta block     {p.get('meta')}")
    print(f"  og:type        {p.get('og_type')}")
    print(f"  canonical      {p.get('canonical')}")
    print(f"  JSON-LD        {p.get('jsonld_type')} | "
          f"keywords: {p.get('keywords')}")
    print(f"  og:image       {p.get('og_image')}")
    print(f"  JSON-LD image  {p.get('jsonld_image')}")
    if p.get("read_next") is None:
        print("  read next      none - the primary tag has no other post")
    else:
        print(f"  read next      {p['read_next']} "
              f"(footer: see all {p.get('read_next_count')})")
    if p.get("body"):
        b = p["body"]
        print(f"  body           {b['paragraphs']} paragraphs, "
              f"{b['list_items']} list items, {b['blockquotes']} blockquotes, "
              f"{b['links']} links")

    if p.get("og_type") != "article":
        fails.append(f"og:type is {p.get('og_type')}, expected article")
    if p.get("jsonld_type") != "Article":
        fails.append(f"JSON-LD @type is {p.get('jsonld_type')}, "
                     "expected Article")
    if p.get("og_image") != p.get("jsonld_image"):
        fails.append("og:image and the JSON-LD image disagree")

    if a.expect_tags:
        want = [t.strip() for t in a.expect_tags.split(",")]
        got = p.get("tag_links", [])
        if got != want:
            fails.append(f"tags in the meta block are {got}, expected {want} "
                         "(order matters: the first is the primary tag)")
        if p.get("keywords") != ", ".join(want):
            fails.append(f"JSON-LD keywords are {p.get('keywords')!r}")

    if a.old_asset:
        stale = []
        for root, _, files in os.walk(a.site):
            for f in files:
                if f.endswith((".html", ".xml", ".txt")):
                    if a.old_asset in read(os.path.join(root, f)):
                        stale.append(os.path.relpath(
                            os.path.join(root, f), a.site))
        if stale:
            fails.append(f"{a.old_asset} is still referenced by "
                         f"{len(stale)} file(s): {stale[:5]}")
        else:
            print(f"  stale refs     none to {a.old_asset}")

    if p.get("body", {}).get("hrefs"):
        print("\noutbound links (this environment cannot reach them, "
              "so they are listed, not checked):")
        for u in p["body"]["hrefs"]:
            print("  " + u)

    if fails:
        print("\nFAILED:")
        for f in fails:
            print("  - " + f)
        sys.exit(1)
    print("\nall checks passed")


if __name__ == "__main__":
    main()
