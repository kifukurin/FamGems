// The background colours someone can choose (see app/globals.css).
// The choice is kept on their device (localStorage), not in the database:
// it is nobody else's business and needs no privacy rules.
export const THEMES = [
  { id: "peach", label: "Peach", paper: "#fff4ec" },
  { id: "bubblegum", label: "Bubblegum", paper: "#fdf0f5" },
  { id: "mint", label: "Mint", paper: "#eef8f3" },
  { id: "lavender", label: "Lavender", paper: "#f5f2fd" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];
export const THEME_KEY = "theme";
export const DEFAULT_THEME: ThemeId = "peach";

export const isTheme = (v: unknown): v is ThemeId => THEMES.some((t) => t.id === v);

/** Puts a theme on the page, and colours the phone's status bar to match. */
export function applyTheme(id: ThemeId) {
  document.documentElement.dataset.theme = id;
  const paper = THEMES.find((t) => t.id === id)!.paper;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", paper);
}

// Runs in <head> before the page is drawn, so the chosen colour shows at
// once instead of flashing peach first. Kept tiny and self-contained.
export const themeScript = `try{var t=localStorage.getItem(${JSON.stringify(THEME_KEY)}),p=${JSON.stringify(
  Object.fromEntries(THEMES.map((t) => [t.id, t.paper])),
)};if(t&&Object.prototype.hasOwnProperty.call(p,t)){document.documentElement.dataset.theme=t;var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",p[t])}}catch(e){}`;
