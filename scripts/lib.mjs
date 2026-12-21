// Small helpers shared by the build scripts in this folder.

export async function getJson(url, headers = {}, init = {}) {
  const res = await fetch(url, { ...init, headers });
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return res.json();
}

// Replaces whatever sits between two marker comments, keeping the markers.
export function replaceBetween(html, start, end, inner) {
  const from = html.indexOf(start);
  const to = html.indexOf(end);
  if (from === -1 || to === -1 || to < from) {
    throw new Error(`index.html is missing ${start} / ${end}`);
  }
  return `${html.slice(0, from + start.length)}${inner}${html.slice(to)}`;
}

// For text taken from data files or remote APIs.
export function escapeText(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
