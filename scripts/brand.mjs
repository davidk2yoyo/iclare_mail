import { writeFileSync } from "node:fs";
const stop = (colors) =>
  colors
    .split(" ")
    .map(
      (c, i, a) => `<stop offset="${i / (a.length - 1)}" stop-color="#${c}"/>`,
    )
    .join("");
const defs = `<defs>
<radialGradient id="b" cx=".33" cy=".15" r=".87">${stop("fff 73ecff 198bff 0051fa 002ba9 038fff")}</radialGradient>
<radialGradient id="a" cx=".32" cy=".15" r=".88">${stop("fff 61ffff 00def7 00a6fb")}</radialGradient>
<radialGradient id="v" cx=".32" cy=".15" r=".88">${stop("fff e5bfff a981ff 6035f5 854cff")}</radialGradient>
<radialGradient id="g" cx=".32" cy=".15" r=".88">${stop("fff 90ffef 0dd8be 009e9f")}</radialGradient>
<linearGradient id="metal" x2="0" y2="1">${stop("83f8ff 168dff 0041ef 0029b7 018bff")}</linearGradient>
<linearGradient id="paper" x2=".15" y2="1">${stop("fff f5fcff b7ddff")}</linearGradient>
<linearGradient id="case" x2=".5" y2="1">${stop("458fff 003477 001747 0057a2")}</linearGradient>
<filter id="s" x="-60%" y="-60%" width="220%" height="240%"><feDropShadow dx="1" dy="4" stdDeviation="3" flood-color="#0032ae" flood-opacity=".32"/></filter>
</defs>`;
const ball = (x, y, r, c) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#${c})" filter="url(#s)"/>`;
const ring = (r, w, c) =>
  `<g fill="none" filter="url(#s)" stroke="url(#${c})"><circle cx="60" cy="60" r="${r}" stroke-width="${w}"/><circle cx="60" cy="59" r="${r + 4}" stroke="#fff" stroke-opacity=".48" stroke-width="1.1"/></g>`;
const envelope = `<g filter="url(#s)"><rect x="60" y="65" width="56" height="43" rx="11" fill="url(#metal)" stroke="#5de7ff"/><rect x="63" y="68" width="50" height="36" rx="8" fill="url(#paper)" stroke="white"/><path d="M69 76 L84 88 Q88 91 92 88 L107 76" stroke="url(#metal)" stroke-width="4.4" stroke-linecap="round" fill="none"/></g>`;
const orbit =
  ring(46, 11, "metal") +
  ring(27.5, 8, "metal") +
  ball(60, 60, 15, "b") +
  ball(26, 29, 10, "b") +
  ball(94, 29, 11, "a") +
  ball(33, 63, 8, "a") +
  ball(59, 32, 8, "a");
const mark = orbit + envelope;
const frame = (dark) =>
  `<rect x="2" y="2" width="116" height="116" rx="31" fill="url(#${dark ? "case" : "paper"})" stroke="#77d9ff" stroke-width="2"/><g transform="translate(9 9) scale(.83)">${mark}</g>`;
const write = (name, content, w = 120) =>
  writeFileSync(
    "public/brand/" + name + ".svg",
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} 120">${defs}${content}</svg>`,
  );
write("mark", mark);
write("orbit", orbit);
write("app", frame(true));
write("light", frame(false));
write(
  "envelope",
  '<g transform="translate(-107 -102) scale(1.87)">' + envelope + "</g>",
);
for (const dark of [true, false])
  for (const compact of [true, false])
    write(
      (compact ? "wordmark" : "lockup") + (dark ? "-dark" : ""),
      (compact ? "" : mark) +
        `<g transform="translate(${compact ? 2 : 132} 0)" font-family="Inter,Arial,sans-serif" fill="${dark ? "#fff" : "#0b1f3b"}"><text y="74" font-weight="750" font-size="78" letter-spacing="-4">iClare<tspan fill="#1776ff">Mail</tspan></text><text y="102" x="5" font-weight="600" font-size="16" letter-spacing="4">BY INNOVALY BUSINESS</text></g>`,
      compact ? 360 : 490,
    );
for (const [name, c, path] of [
  ["inbox", "b", "M32 69V43H88V78H32Z M33 46L60 64L87 46"],
  ["finance", "g", "M38 80V65M59 80V49M80 80V34"],
  ["follow", "v", "M80 45A25 25 0 1 0 83 70M81 30V49H62"],
])
  write(
    name,
    `<rect x="9" y="9" width="102" height="102" fill="url(#${c})" rx="32" filter="url(#s)"/><path d="${path}" fill="none" stroke="white" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>`,
  );
