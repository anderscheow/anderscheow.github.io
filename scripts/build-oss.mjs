// Rebuilds the open source list in index.html from data/projects.json,
// adding current numbers from GitHub and pub.dev.
// Run by .github/workflows/refresh.yml, or by hand: node scripts/build-oss.mjs
// If any lookup fails the script exits without touching index.html.

import { readFile, writeFile } from "node:fs/promises";

const START = "<!-- oss:start -->";
const END = "<!-- oss:end -->";

const githubHeaders = {
  Accept: "application/vnd.github+json",
  "User-Agent": "anderscheow.github.io",
  ...(process.env.GH_TOKEN && { Authorization: `Bearer ${process.env.GH_TOKEN}` }),
};

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return res.json();
}

async function githubStats(repo) {
  const api = `https://api.github.com/repos/${repo}`;
  const [info, tags] = await Promise.all([
    getJson(api, githubHeaders),
    getJson(`${api}/tags?per_page=1`, githubHeaders),
  ]);
  return { stars: info.stargazers_count, version: tags[0]?.name };
}

async function pubStats(pkg) {
  const api = `https://pub.dev/api/packages/${pkg}`;
  const [info, score] = await Promise.all([getJson(api), getJson(`${api}/score`)]);
  return { likes: score.likeCount, version: info.latest.version };
}

function statsFor(project) {
  if (project.github) return githubStats(project.github);
  if (project.pub) return pubStats(project.pub);
  return Promise.resolve({});
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function metaLine({ stars, likes, version }) {
  const parts = [];
  if (stars) parts.push(plural(stars, "star"));
  if (likes) parts.push(plural(likes, "like"));
  if (version) parts.push(`latest v${version.replace(/^v/, "")}`);
  return parts.join(" · ");
}

// name, url and kind are plain text. description is trusted HTML from our own file.
function escapeText(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function renderItem(project, stats) {
  const meta = metaLine(stats);
  return [
    "        <li>",
    `          <h3><a href="${escapeText(project.url)}">${escapeText(project.name)}</a></h3>`,
    `          <p class="kind">${escapeText(project.kind)}</p>`,
    `          <p>${project.description}</p>`,
    ...(meta ? [`          <p class="meta">${meta}</p>`] : []),
    "        </li>",
  ].join("\n");
}

function replaceBetweenMarkers(html, inner) {
  const start = html.indexOf(START);
  const end = html.indexOf(END);
  if (start === -1 || end === -1 || end < start) {
    throw new Error(`index.html is missing ${START} / ${END}`);
  }
  return `${html.slice(0, start + START.length)}\n${inner}\n        ${html.slice(end)}`;
}

const projects = JSON.parse(await readFile("data/projects.json", "utf8"));
const allStats = await Promise.all(projects.map(statsFor));
const items = projects.map((project, i) => renderItem(project, allStats[i])).join("\n");

const html = await readFile("index.html", "utf8");
await writeFile("index.html", replaceBetweenMarkers(html, items));
