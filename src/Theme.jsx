import { useState } from "react";

const key = "phonebook.theme";
function preferredTheme() {
  try {
    const saved = localStorage.getItem(key);
    if (saved === "dark" || saved === "light") return saved;
  } catch {}
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
const root = document.documentElement;
root.dataset.theme = preferredTheme();

export default function Theme() {
  const [dark, setDark] = useState(root.dataset.theme === "dark");
  const label = dark ? "Включить светлую тему" : "Включить тёмную тему";
  function toggle() {
    const theme = dark ? "light" : "dark";
    root.dataset.theme = theme;
    setDark(!dark);
    try { localStorage.setItem(key, theme); } catch {}
  }
  return (
    <button type="button" className="icon-btn theme" aria-label={label} title={label} onClick={toggle}>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {dark ? <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
        </> : <path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10Z" />}
      </svg>
    </button>
  );
}
