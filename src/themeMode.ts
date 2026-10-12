import { useSyncExternalStore } from "react";

// Lights on (light theme) or off (dark). Follows the device until someone flips
// the switch; index.html applies the saved choice before first paint.
export type Theme = "light" | "dark";
const KEY = "cc:theme";
const listeners = new Set<() => void>();
const media =
  typeof matchMedia === "function"
    ? matchMedia("(prefers-color-scheme: dark)")
    : undefined;

function saved(): Theme | undefined {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : undefined;
  } catch {
    return undefined;
  }
}
let theme: Theme = saved() || (media?.matches ? "dark" : "light");

function apply() {
  document.documentElement.dataset.theme = theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", theme === "dark" ? "#1a1330" : "#ffd23f");
  listeners.forEach((l) => l());
}
media?.addEventListener?.("change", (e) => {
  if (saved()) return;
  theme = e.matches ? "dark" : "light";
  apply();
});

export function setTheme(next: Theme) {
  theme = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* the choice just won't persist */
  }
  apply();
}

export function useTheme() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => theme,
    () => "light" as Theme,
  );
}
