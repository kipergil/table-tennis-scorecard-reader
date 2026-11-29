// Light/dark theme: "system" (follow the OS), "light" or "dark", remembered per device.
// An inline script in each page's <head> applies the saved choice before first paint.
const KEY = "rallysheet.theme";
const MODES = ["system", "light", "dark"];
const media = window.matchMedia("(prefers-color-scheme: dark)");

const ICONS = {
  system: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 21h8M12 17v4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  light: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  dark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
};
const LABELS = { system: "Theme: match system", light: "Theme: light", dark: "Theme: dark" };

export function getTheme() {
  try {
    const v = localStorage.getItem(KEY);
    return MODES.includes(v) ? v : "system";
  } catch {
    return "system";
  }
}

function isDark(mode) {
  return mode === "dark" || (mode === "system" && media.matches);
}

export function applyTheme(mode) {
  const root = document.documentElement;
  if (mode === "system") delete root.dataset.theme;
  else root.dataset.theme = mode;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", isDark(mode) ? "#0b1a2e" : "#f4f6fa");
}

export function initThemeToggle(button) {
  const render = () => {
    const mode = getTheme();
    button.innerHTML = ICONS[mode];
    button.title = `${LABELS[mode]} (click to change)`;
    button.setAttribute("aria-label", LABELS[mode]);
  };
  button.addEventListener("click", () => {
    const next = MODES[(MODES.indexOf(getTheme()) + 1) % MODES.length];
    try { localStorage.setItem(KEY, next); } catch { /* private mode: applies for this page only */ }
    applyTheme(next);
    render();
  });
  media.addEventListener?.("change", () => applyTheme(getTheme()));
  applyTheme(getTheme());
  render();
}

// Same logic as the inline <head> snippet, kept here for reference and reuse.
export const HEAD_SNIPPET =
  '<script>try{var t=localStorage.getItem("rallysheet.theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}</script>';
