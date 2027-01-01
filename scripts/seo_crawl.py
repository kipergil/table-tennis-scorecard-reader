#!/usr/bin/env python3
"""SEO crawl of every URL in a sitemap. Standard library only.

Usage:
  python3 scripts/seo_crawl.py https://www.snapscorecard.xyz          # live site
  python3 scripts/seo_crawl.py http://localhost:3123 --origin https://www.snapscorecard.xyz
      (crawl a local server; sitemap URLs on --origin are fetched from the local base instead)
  add --json out.json to save the raw rows.

Reports, per URL: status, title and length, meta description and length, H1 count,
canonical, robots, JSON-LD types (and parse errors), HTML size, word count.
Then lists problems: duplicates, long titles/descriptions, H1 issues, noindex in the
sitemap, broken internal links and oversized pages.
"""
import json
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from html.parser import HTMLParser

UA = "SnapScoreCard-SEO-crawl/1.0"
TITLE_MAX, DESC_MAX, HTML_MAX = 60, 155, 150_000


def fetch(url, method="GET"):
    req = urllib.request.Request(url, method=method, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, r.geturl(), r.read().decode("utf-8", "replace") if method == "GET" else ""
    except urllib.error.HTTPError as e:
        return e.code, url, ""
    except Exception as e:  # network error
        return 0, url, str(e)


class Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title, self.desc, self.canonical, self.robots = "", None, None, None
        self.h1, self.jsonld, self.links, self.text = 0, [], [], []
        self._in = None
        self._skip = 0

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "title":
            self._in = "title"
        elif tag == "meta" and (a.get("name") or "").lower() == "description":
            self.desc = a.get("content", "")
        elif tag == "meta" and (a.get("name") or "").lower() == "robots":
            self.robots = a.get("content", "")
        elif tag == "link" and "canonical" in (a.get("rel") or "").split():
            self.canonical = a.get("href")
        elif tag == "h1":
            self.h1 += 1
        elif tag == "script" and (a.get("type") or "") == "application/ld+json":
            self._in = "ld"
            self.jsonld.append("")
        elif tag in ("script", "style", "template", "svg"):
            self._skip += 1
        elif tag == "a" and a.get("href"):
            self.links.append(a["href"])

    def handle_endtag(self, tag):
        if tag in ("title", "script") and self._in:
            self._in = None
        elif tag in ("script", "style", "template", "svg") and self._skip:
            self._skip -= 1

    def handle_data(self, data):
        if self._in == "title":
            self.title += data
        elif self._in == "ld":
            self.jsonld[-1] += data
        elif not self._skip:
            self.text.append(data)


def ld_types(blocks):
    types, errors = [], 0
    for b in blocks:
        try:
            d = json.loads(b)
        except ValueError:
            errors += 1
            continue
        stack = d if isinstance(d, list) else [d]
        while stack:
            x = stack.pop()
            if isinstance(x, dict):
                t = x.get("@type")
                if t:
                    types += t if isinstance(t, list) else [t]
                stack += [v for v in x.values() if isinstance(v, (dict, list))]
            elif isinstance(x, list):
                stack += x
    return sorted(set(types)), errors


def main():
    args = sys.argv[1:]
    if not args:
        sys.exit(__doc__)
    base = args[0].rstrip("/")
    origin = args[args.index("--origin") + 1].rstrip("/") if "--origin" in args else base
    out = args[args.index("--json") + 1] if "--json" in args else None
    local = lambda u: base + u[len(origin):] if u.startswith(origin) else u

    # Every sitemap listed in robots.txt (falls back to /sitemap.xml).
    _, _, robots = fetch(base + "/robots.txt")
    maps = re.findall(r"(?im)^sitemap:\s*(\S+)", robots) or [origin + "/sitemap.xml"]
    urls = []
    for sm_url in maps:
        st, _, sm = fetch(local(sm_url))
        found = re.findall(r"<loc>\s*([^<\s]+)\s*</loc>", sm)
        print(f"sitemap {sm_url}: HTTP {st}, {len(found)} URLs")
        urls += [u for u in found if u not in urls]
    print()
    rows, internal = [], set()
    for u in urls:
        st, final, body = fetch(local(u))
        p = Page()
        p.feed(body)
        types, errs = ld_types(p.jsonld)
        words = len(re.findall(r"\w+", " ".join(p.text)))
        row = dict(url=u, status=st, redirected=final != local(u), title=p.title.strip(), title_len=len(p.title.strip()),
                   desc=p.desc, desc_len=len(p.desc or ""), h1=p.h1, canonical=p.canonical, robots=p.robots,
                   jsonld=types, jsonld_errors=errs, html_bytes=len(body.encode()), words=words)
        rows.append(row)
        for h in p.links:
            full = urllib.parse.urljoin(u, h).split("#")[0].split("?")[0]
            if full.startswith(origin):
                internal.add(full)
        print(f"{st} {u}\n    title({row['title_len']}): {row['title']}\n    desc({row['desc_len']}) h1={p.h1} "
              f"canonical={p.canonical} robots={p.robots}\n    jsonld={types} errors={errs} "
              f"html={row['html_bytes']//1024}KB words={words}")

    problems = []
    seen = {}
    for r in rows:
        for k in ("title", "desc"):
            if r[k]:
                seen.setdefault((k, r[k]), []).append(r["url"])
        if r["status"] != 200: problems.append(f"status {r['status']}: {r['url']}")
        if r["title_len"] > TITLE_MAX: problems.append(f"title {r['title_len']} chars: {r['url']}")
        if not r["title"]: problems.append(f"missing title: {r['url']}")
        if not r["desc"]: problems.append(f"missing description: {r['url']}")
        elif r["desc_len"] > DESC_MAX: problems.append(f"description {r['desc_len']} chars: {r['url']}")
        if r["h1"] != 1: problems.append(f"{r['h1']} H1s: {r['url']}")
        if not r["canonical"]: problems.append(f"no canonical: {r['url']}")
        elif r["canonical"].rstrip("/") != r["url"].rstrip("/"): problems.append(f"canonical {r['canonical']} != {r['url']}")
        if r["robots"] and "noindex" in r["robots"]: problems.append(f"noindex page in sitemap: {r['url']}")
        if r["jsonld_errors"]: problems.append(f"{r['jsonld_errors']} JSON-LD block(s) do not parse: {r['url']}")
        if r["html_bytes"] > HTML_MAX: problems.append(f"large HTML {r['html_bytes']//1024}KB: {r['url']}")
    for (k, v), us in seen.items():
        if len(us) > 1: problems.append(f"duplicate {k} on {len(us)} pages: {v[:60]!r}")
    checked = set(urls)
    for link in sorted(internal - checked):
        path = urllib.parse.urlparse(link).path
        if path.startswith(("/api/", "/s/")) or re.search(r"\.(png|jpe?g|webp|svg|pdf|xml|txt|css|js)$", path):
            continue
        st, _, _ = fetch(local(link), "HEAD")
        if st >= 400 or st == 0: problems.append(f"broken internal link ({st}): {link}")
        elif link.rstrip("/") + "/" not in {x.rstrip("/") + "/" for x in urls}:
            problems.append(f"internal page not in sitemap: {link}")
    print(f"\n{len(rows)} pages, {len(problems)} problems")
    for x in problems:
        print("  -", x)
    if out:
        json.dump(dict(rows=rows, problems=problems), open(out, "w"), indent=1)


if __name__ == "__main__":
    main()
