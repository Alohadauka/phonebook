import { useState } from "react";
import { api } from "./auth";
import { useDirectory } from "./store";
import "@fontsource-variable/roboto";
import "@fontsource-variable/noto-serif";

const fonts = {
  Manrope: '"Manrope Variable", sans-serif',
  Roboto: '"Roboto Variable", sans-serif',
  "Noto Serif": '"Noto Serif Variable", serif',
};

export function applyFont(name) {
  document.documentElement.style.setProperty(
    "--font",
    fonts[name] || fonts.Manrope,
  );
}

export function Appearance({ session }) {
  const [selected, select] = useState(session.font);
  const [busy, wait] = useState(false);
  const { notify } = useDirectory();
  async function save() {
    wait(true);
    try {
      const { font } = await api("site", { font: selected }, "PATCH");
      applyFont(font);
      window.dispatchEvent(
        new CustomEvent("site-change", { detail: { font } }),
      );
      notify("Шрифт сайта сохранён");
    } catch (e) {
      notify(e.message, "danger");
    } finally {
      wait(false);
    }
  }
  return (
    <section className="card stack">
      <h2>Оформление сайта</h2>
      <p>
        Выберите бесплатный шрифт для всех страниц. Каждый вариант поддерживает
        кириллицу и работает без интернета.
      </p>
      <div className="font-options">
        {Object.entries(fonts).map(([name, family]) => (
          <button
            type="button"
            key={name}
            disabled={busy}
            style={{ fontFamily: family }}
            aria-pressed={selected === name}
            onClick={() => select(name)}
          >
            <strong>Аа Бб</strong>
            <span>{name}</span>
            <small>{session.font === name ? "На сайте" : "Выбрать"}</small>
          </button>
        ))}
      </div>
      <div className="font-example" style={{ fontFamily: fonts[selected] }}>
        <small>Предпросмотр</small>
        <h2>Телефонный справочник</h2>
        <p>Иванов Алексей Петрович · Инженер</p>
        <p>+7 (000) 123-45-67</p>
      </div>
      <div className="form-actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || selected === session.font}
          onClick={save}
        >
          Применить ко всему сайту
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy}
          onClick={() => select("Manrope")}
        >
          Выбрать исходный шрифт
        </button>
      </div>
    </section>
  );
}
