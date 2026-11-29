// Sport icons defined once as SVG path data (24x24 grid), so the same shapes are used
// for inline <svg> in the page and drawn onto the social image canvas via Path2D.
// Each icon is a list of parts; "accent" parts (the ball) take the accent colour.
// Holes (padel racket, pickleball ball) are extra sub-paths filled with the even-odd rule.

const circle = (cx, cy, r) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
const ellipse = (cx, cy, rx, ry) => `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`;
const rrect = (x, y, w, h, r) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}Z`;

export const SPORT_ICONS = {
  // Round rubber bat with a short handle, ball top-right.
  table_tennis: [
    { d: circle(9.5, 9.5, 7) + "M13.6 15.1l1.5-1.5 5.6 5.6a1.1 1.1 0 0 1 0 1.5l-.1.1a1.1 1.1 0 0 1-1.5 0z" },
    { d: circle(19.4, 4.6, 2.3), accent: true },
  ],
  // Perforated teardrop racket with a throat and handle, ball top-right.
  padel: [
    {
      d:
        ellipse(10, 8.6, 6, 7.1) +
        circle(8, 6, 0.95) + circle(12, 6, 0.95) + circle(10, 8.8, 0.95) + circle(8, 11.6, 0.95) + circle(12, 11.6, 0.95) +
        "M8.5 15.3h3l-.4 2.1v4.1a1.1 1.1 0 0 1-2.2 0v-4.1z",
    },
    { d: circle(19.4, 4.6, 2.3), accent: true },
  ],
  // Square-ish paddle and a holed plastic ball.
  pickleball: [
    { d: rrect(2.5, 2, 12, 13, 4.2) + rrect(7.1, 14, 2.8, 8, 1.3) },
    { d: circle(18.8, 16.4, 3.4) + circle(17.6, 15.3, 0.65) + circle(20.1, 15.6, 0.65) + circle(18.9, 17.9, 0.65), accent: true },
  ],
  // Sparkles for "auto-detect".
  auto: [
    { d: "M11 2.5l1.9 5.6 5.6 1.9-5.6 1.9L11 17.5l-1.9-5.6L3.5 10l5.6-1.9z" },
    { d: "M18.5 14.5l.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9z", accent: true },
  ],
};

/** Inline SVG markup for the page (main parts use currentColor, the ball uses var(--ball)). */
export function sportIconSvg(id, cls = "sport-icon") {
  const parts = SPORT_ICONS[id] || SPORT_ICONS.auto;
  const paths = parts
    .map((p) => `<path fill-rule="evenodd" d="${p.d}" fill="${p.accent ? "var(--ball)" : "currentColor"}"/>`)
    .join("");
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
}

/** Draw a sport icon on a canvas, `size` px square, top-left at (x, y). */
export function drawSportIcon(ctx, id, x, y, size, color, accent) {
  const parts = SPORT_ICONS[id] || SPORT_ICONS.auto;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  for (const p of parts) {
    ctx.fillStyle = p.accent ? accent : color;
    ctx.fill(new Path2D(p.d), "evenodd");
  }
  ctx.restore();
}
