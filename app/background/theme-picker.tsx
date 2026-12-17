"use client";
import { useSyncExternalStore } from "react";
import { applyTheme, DEFAULT_THEME, isTheme, THEME_KEY, THEMES, type ThemeId } from "@/lib/themes";

// Tells React when the choice changes (here or in another tab).
function subscribe(changed: () => void) {
  window.addEventListener("storage", changed);
  window.addEventListener("themechange", changed);
  return () => {
    window.removeEventListener("storage", changed);
    window.removeEventListener("themechange", changed);
  };
}
const chosen = (): ThemeId => {
  const t = localStorage.getItem(THEME_KEY);
  return isTheme(t) ? t : DEFAULT_THEME;
};

export function ThemePicker() {
  const current = useSyncExternalStore(subscribe, chosen, () => DEFAULT_THEME);

  function choose(id: ThemeId) {
    localStorage.setItem(THEME_KEY, id);
    applyTheme(id);
    window.dispatchEvent(new Event("themechange"));
  }

  return (
    <ul className="grid grid-cols-2 gap-4">
      {THEMES.map((t) => (
        <li key={t.id}>
          <button type="button" data-theme={t.id} aria-pressed={current === t.id} onClick={() => choose(t.id)}
            className={`print flex h-36 w-full flex-col items-center justify-end overflow-hidden rounded-3xl p-3 shadow-sm ring-4 ${current === t.id ? "ring-brand" : "ring-white"}`}>
            <span className="rounded-full bg-white px-4 py-1.5 font-medium text-deep shadow-sm">
              {current === t.id && "✓ "}{t.label}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
