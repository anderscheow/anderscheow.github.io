// Fills the numbers in the About section from the public GitHub API.
// Run by the weekly workflow. Leaves index.html alone if the lookup fails.

import { readFile, writeFile } from "node:fs/promises";
import { getJson, replaceBetween } from "./lib.mjs";

const login = "anderscheow";
const query = `query($login: String!) {
  user(login: $login) {
    followers { totalCount }
    repositories(first: 100, ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false) {
      totalCount
      nodes { stargazerCount }
    }
    contributionsCollection { contributionCalendar { totalContributions } }
  }
}`;

async function loadNumbers() {
  const { data, errors } = await getJson(
    "https://api.github.com/graphql",
    { Authorization: `Bearer ${process.env.GH_TOKEN}` },
    { method: "POST", body: JSON.stringify({ query, variables: { login } }) },
  );
  if (errors) throw new Error(errors.map((e) => e.message).join("; "));
  const user = data.user;
  return {
    repos: user.repositories.totalCount,
    stars: user.repositories.nodes.reduce((sum, repo) => sum + repo.stargazerCount, 0),
    followers: user.followers.totalCount,
    contributions: user.contributionsCollection.contributionCalendar.totalContributions,
  };
}

function render({ repos, stars, followers, contributions }) {
  const item = (value, label) => `<div><dt>${label}</dt><dd>${value.toLocaleString("en-US")}</dd></div>`;
  const rows = [
    item(repos, "Public repositories"),
    item(stars, "Stars on them"),
    item(followers, "Followers"),
    item(contributions, "Contributions in the last year"),
  ];
  return `\n          ${rows.join("\n          ")}\n        `;
}

const numbers = await loadNumbers();
const html = await readFile("index.html", "utf8");
await writeFile(
  "index.html",
  replaceBetween(html, "<!-- stats:start -->", "<!-- stats:end -->", render(numbers)),
);
console.log(numbers);
