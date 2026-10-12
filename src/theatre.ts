import { useSyncExternalStore } from "react";

// Theatre mode is one preference for every TV on the site, remembered per browser.
const KEY = "cc:theatre";
const listeners = new Set<() => void>();
let on = read();

function read() {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function setTheatre(value: boolean) {
  on = value;
  try {
    localStorage.setItem(KEY, value ? "1" : "0");
  } catch {
    /* the preference just won't persist */
  }
  listeners.forEach((l) => l());
}

export function useTheatre() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => on,
    () => false,
  );
}
