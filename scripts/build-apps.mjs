// Fills in the "version, released month" line of each iOS app in index.html
// from Apple's public lookup. Each line sits between <!-- ios:ID --> and <!-- /ios:ID -->.
// Run by .github/workflows/refresh.yml, or by hand: node scripts/build-apps.mjs
// If any lookup fails the script exits without touching index.html.

import { readFile, writeFile } from "node:fs/promises";
import { escapeText, getJson, replaceBetween } from "./lib.mjs";

const monthYear = new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" });

async function releaseLine(id) {
  const { results } = await getJson(`https://itunes.apple.com/lookup?id=${id}&country=us`);
  if (results.length === 0) throw new Error(`App Store has no app with id ${id}`);
  const { version, currentVersionReleaseDate } = results[0];
  const released = monthYear.format(new Date(currentVersionReleaseDate));
  return `App Store version ${escapeText(version)}, released ${released}`;
}

let html = await readFile("index.html", "utf8");
const ids = [...html.matchAll(/<!-- ios:(\d+) -->/g)].map((match) => match[1]);

for (const id of ids) {
  html = replaceBetween(html, `<!-- ios:${id} -->`, `<!-- /ios:${id} -->`, await releaseLine(id));
}

await writeFile("index.html", html);
