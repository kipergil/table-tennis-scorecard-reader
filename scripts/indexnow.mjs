// Tell Bing, Yandex and other IndexNow engines about the site's URLs (https://www.indexnow.org/).
// Reads every sitemap listed in the live robots.txt, so new guides are included automatically.
//   node scripts/indexnow.mjs            submit all URLs
//   node scripts/indexnow.mjs --dry-run  list them only
//   node scripts/indexnow.mjs /guides/x  submit specific paths
// The key is public by design: it must match public/<key>.txt on the site.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ORIGIN = "https://www.snapscorecard.xyz";
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
const keyFile = fs.readdirSync(PUBLIC).find((f) => /^[0-9a-f]{32}\.txt$/.test(f));
if (!keyFile) throw new Error("No IndexNow key file (public/<32 hex>.txt) found.");
const key = keyFile.slice(0, -4);

const args = process.argv.slice(2);
const dry = args.includes("--dry-run");
let urls = args.filter((a) => a.startsWith("/")).map((p) => ORIGIN + p);

if (!urls.length) {
  const robots = await (await fetch(`${ORIGIN}/robots.txt`)).text();
  const maps = [...robots.matchAll(/^sitemap:\s*(\S+)/gim)].map((m) => m[1]);
  for (const sm of maps) {
    const xml = await (await fetch(sm)).text();
    urls.push(...[...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1]));
  }
  urls = [...new Set(urls)];
}
console.log(`${urls.length} URLs`);
urls.forEach((u) => console.log("  " + u));
if (dry) process.exit(0);

const res = await fetch("https://api.indexnow.org/indexnow", {
  method: "POST",
  headers: { "content-type": "application/json; charset=utf-8" },
  body: JSON.stringify({ host: new URL(ORIGIN).host, key, keyLocation: `${ORIGIN}/${keyFile}`, urlList: urls }),
});
console.log(`IndexNow: HTTP ${res.status} ${res.statusText}`, (await res.text()).slice(0, 200));
// 200/202 = accepted. 403 = key file not reachable yet (deploy first). 422 = URLs don't match the host.
