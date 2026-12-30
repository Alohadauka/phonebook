import { Appearance } from "../site";
import { Accounts } from "../auth";
import Units from "./Units";
import Subdivisions from "./Subdivisions";
import { Departments, Exchange } from "../admin";
import { useState } from "react";
import { useDirectory } from "../store";

export default function Settings({ session, onLogout }) {
  const [tab, choose] = useState("Общие");
  const directory = useDirectory();
  const [systemName, setSystemName] = useState(directory.settings.systemName);
  const [organization, setOrganization] = useState(
    directory.settings.organization,
  );
  const isAdmin = session.role === "admin";

  function save(event) {
    event.preventDefault();
    directory.updateSettings({
      systemName: systemName.trim() || "Телефонный справочник",
      organization: organization.trim() || "Воинская часть",
    });
  }

  function downloadOld() {
    try {
      const raw = localStorage.getItem("mil-directory-v1");
      if (!raw)
        return directory.notify(
          "В этом браузере по текущему адресу нет прежних данных",
          "danger",
        );
      const blob = new Blob([raw], { type: "application/json" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "old-directory.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 3000);
    } catch {
      directory.notify("Нет доступа к хранилищу браузера", "danger");
    }
  }
  function exportData() {
    const payload = {
      departments: directory.departments,
      users: directory.users,
      units: directory.units,
      subdivisions: directory.subdivisions,
      settings: directory.settings,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "phone-directory.json";
    link.click();
    URL.revokeObjectURL(url);
  }

  function importData(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result));
        if (
          !Array.isArray(data.users) ||
          !Array.isArray(data.units) ||
          !Array.isArray(data.subdivisions)
        ) {
          directory.notify(
            "Файл не является резервной копией справочника",
            "danger",
          );
          return;
        }
        const fallback = directory;
        if (
          !confirm(
            "Заменить весь справочник из JSON? Перед заменой будет создана резервная копия.",
          )
        )
          return;
        directory.replaceState({
          departments: data.departments || [],
          users: data.users,
          units: data.units,
          subdivisions: data.subdivisions,
          settings: { ...fallback.settings, ...(data.settings || {}) },
        });
      } catch {
        directory.notify("Не удалось прочитать файл", "danger");
      }
    };
    reader.readAsText(file);
  }

  return (
    <div className="stack settings-layout">
      <div className="settings-tabs" role="group" aria-label="Разделы настроек">
        {[
          "Общие",
          "Воинские части",
          "Подразделения",
          "Отделы",
          "Оформление сайта",
          "Права доступа",
        ].map((name) => (
          <button
            key={name}
            className={tab === name ? "btn btn-primary" : "btn btn-ghost"}
            aria-pressed={tab === name}
            onClick={() => choose(name)}
          >
            {name}
          </button>
        ))}
      </div>
      {tab === "Воинские части" && <Units isAdmin={isAdmin} />}
      {tab === "Подразделения" && <Subdivisions isAdmin={isAdmin} />}
      {tab === "Отделы" && <Departments isAdmin={isAdmin} />}
      {tab === "Оформление сайта" && <Appearance session={session} />}
      {tab === "Права доступа" && <Accounts session={session} />}
      {tab === "Общие" && (
        <>
          <form className="card form-card" onSubmit={save}>
            <div className="section-head">
              <div>
                <h2>Параметры системы</h2>
                <p>Название отображается в боковой панели.</p>
              </div>
            </div>
            <div className="form-grid">
              <label className="field">
                <span>Название системы</span>
                <input
                  value={systemName}
                  onChange={(event) => setSystemName(event.target.value)}
                  disabled={!isAdmin}
                />
              </label>
              <label className="field">
                <span>Организация</span>
                <input
                  value={organization}
                  onChange={(event) => setOrganization(event.target.value)}
                  disabled={!isAdmin}
                />
              </label>
            </div>
            {isAdmin ? (
              <button type="submit" className="btn btn-primary">
                Сохранить настройки
              </button>
            ) : (
              <p className="muted">
                Изменение настроек доступно администратору.
              </p>
            )}
          </form>

          <section className="card">
            <h2>Учётная запись</h2>
            <dl className="details">
              <div>
                <dt>Пользователь</dt>
                <dd>{session.displayName}</dd>
              </div>
              <div>
                <dt>Роль</dt>
                <dd>{isAdmin ? "Администратор" : "Сотрудник"}</dd>
              </div>
              <div>
                <dt>Логин</dt>
                <dd>{session.login}</dd>
              </div>
            </dl>
            <button type="button" className="btn btn-ghost" onClick={onLogout}>
              Выйти
            </button>
          </section>

          <Exchange />
          {isAdmin ? (
            <section className="card">
              <h2>Данные</h2>
              <p>
                Справочник хранится на сервере. Резервную копию можно выгрузить
                и загрузить обратно.
              </p>
              <div className="form-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={exportData}
                >
                  Выгрузить JSON
                </button>
                <button
                  className="btn btn-ghost"
                  type="button"
                  onClick={downloadOld}
                >
                  Скачать прежние данные браузера
                </button>
                <label className="btn btn-ghost file-btn">
                  Загрузить JSON
                  <input
                    type="file"
                    accept="application/json,.json"
                    onChange={importData}
                  />
                </label>
              </div>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
