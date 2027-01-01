# SnapScoreCard: search engines, outreach and upkeep

This is the owner's checklist for the SEO work. Some steps only you can do, because they need your Google or Microsoft account or your own name on an email. The technical work is described in `docs/seo-audit.md`.

## 1. Google Search Console (about 10 minutes, once)

1. Go to https://search.google.com/search-console and click **Add property**.
2. Choose **Domain** and enter `snapscorecard.xyz`. A Domain property covers both www and the bare domain.
3. Google shows a TXT record. Add it in Vercel: **Domains → snapscorecard.xyz → DNS Records → Add**, type `TXT`, name `@`, value as shown. Then click **Verify** in Search Console. It can take a few minutes.
4. Go to **Sitemaps** and submit both sitemaps:
   - `https://www.snapscorecard.xyz/sitemap.xml`
   - `https://www.snapscorecard.xyz/guides/sitemap.xml`
5. Use **URL inspection** on the home page, `/score-sheets/` and each published guide, then click **Request indexing**.
6. Run the **Rich Results Test** (https://search.google.com/test/rich-results) on:
   - the home page (FAQ, WebApplication),
   - a score sheet page (FAQ, ItemList),
   - a published guide (Article, Breadcrumb).

**What to watch (Performance report, after 2–4 weeks):** queries with impressions but few clicks. Those pages need a better title or description.

## 2. Bing Webmaster Tools (about 5 minutes)

Bing also feeds ChatGPT search, Copilot and DuckDuckGo.

1. Go to https://www.bing.com/webmasters.
2. Choose **Import from Google Search Console**. This copies the site and its sitemaps in one step. Do step 1 first.
3. If the import isn't offered, add the site and verify it with the same DNS TXT method.
4. IndexNow is already set up: the key file is `public/<key>.txt` and the script is `scripts/indexnow.mjs`. Bing picks up new URLs as soon as the script runs (see section 4).

## 3. Link outreach

**The asset to offer** is the free score sheet pack, https://www.snapscorecard.xyz/score-sheets/: 9 sheets, free to print and copy. The page has copy-paste link and badge code under "Share the sheets on your club or league site".

**Where to ask.** All URLs were checked on 1 January 2027; 403 means the site blocks automated checks but exists.

| Who | Where | Ask |
| --- | --- | --- |
| Table Tennis England | https://www.tabletennisengland.co.uk/ | Club resources or league admin pages: link to the free league match card. |
| Table Tennis Scotland | https://tabletennisscotland.co.uk/ | Same. |
| Table Tennis Ireland | https://tabletennisireland.ie/ | Same. |
| USA Table Tennis | https://www.usatt.org/ | Club or league organiser resources. |
| Table Tennis Australia | https://www.tabletennis.org.au/ | Same. |
| Table Tennis Canada | https://tabletennis.ca/ | Same. |
| ITTF | https://www.ittf.com/ (403 to bots) | Hard to get; only if you have a contact. |
| USA Pickleball | https://usapickleball.org/ | Club and tournament resources: the pickleball match and round robin sheets. |
| Pickleball England | https://www.pickleballengland.org/ | Same. |
| LTA Padel | https://www.lta.org.uk/padel/ (redirects to ltapadel.org.uk) | Club resources: the Americano sheet. |
| FIP (padel) | https://www.padelfip.com/ (403 to bots) | Low chance; skip unless you have a contact. |
| **Your local leagues and county associations** | their websites | The **best chance**: a results page or "documents" section linking to the sheets, and the badge on their results page. |
| Reddit | https://www.reddit.com/r/tabletennis/, https://www.reddit.com/r/Pickleball/, https://www.reddit.com/r/padel/ | Share the sheets once, as a helpful post, not an ad. Read each subreddit's self-promotion rules first. Reddit links are nofollow, but they bring visitors and brand searches. |
| TableTennisDaily forum | https://www.tabletennisdaily.com/forum/ | A post in the club or league section. |

**Email template** (edit before sending; send from your own address):

> Subject: Free printable score sheets for your clubs
>
> Hi [name],
>
> I made a set of free printable score sheets for table tennis, pickleball and padel: a singles/doubles match sheet, a 3 v 3 team league card, a round robin grid and more, as A4 and US Letter PDFs. They're free to print and copy: https://www.snapscorecard.xyz/score-sheets/
>
> If they'd be useful to your clubs or league secretaries, a link from your resources page would be very welcome.
>
> Thanks, [your name]

**Rules for yourself**
- One email per organisation.
- No paid links.
- No link exchanges.
- No comment spam.

## 4. Keep it running

**After each deploy that adds or changes pages** (new guide, new sheet, new persona page):

```
node scripts/indexnow.mjs          # tells Bing and others about every URL in the sitemaps
python3 scripts/seo_crawl.py https://www.snapscorecard.xyz   # should say "0 problems"
```

**Publishing a guide:**
1. In Directus, open **SnapScoreCard → Guides**, review the draft and set **Status = Published** with **Date published**.
2. Wait about 10 minutes for the edge cache.
3. Run `node scripts/indexnow.mjs /guides/<slug>` and request indexing in Search Console.

**Retiring a page:** never delete it.
- For a guide, set **Status = Archived**. It keeps its URL, becomes noindex and drops out of the sitemap.
- For a static page, add a 301 redirect in `vercel.json`.

**Changing a page's title or description:** edit `scripts/usecase-pages.mjs` (static pages) or the guide in Directus. Then run `node scripts/usecase-pages.mjs` and commit. Keep titles to 60 characters or fewer and descriptions to 155 or fewer; the crawl script flags longer ones.

**Every 3 months:**
- In Search Console, check Pages → "Why pages aren't indexed" and the Core Web Vitals report.
- Re-run Lighthouse on the home page. The target is Performance 90+ and LCP under 2.5 s.
- Write one new guide for the query with the most impressions that has no page of its own.

**Don't:**
- Put scorecards or shared results (`/s/…`) in the sitemap. They are private user content and robots.txt blocks them.
- Publish a guide that has no sources.
