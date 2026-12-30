import Theme from "./Theme";
import { Gate, roles, logout, api } from "./auth";
import { useEffect, useRef, useState } from "react";
import { findSubdivision, findUnit, formatMobile, fullName } from "./data";
import Directory from "./pages/Directory";
import Home from "./pages/Home";
import Settings from "./pages/Settings";
import UserForm from "./pages/UserForm";
import { DirectoryProvider, useDirectory } from "./store";
import { Forbidden, Icon, Modal } from "./ui";

import { History } from "./admin";
const NAV = [
  { id: "home", label: "Главная", icon: "home" },
  { id: "directory", label: "Телефонный справочник", icon: "book" },
  {
    id: "form",
    label: "Добавить пользователя",
    icon: "user-plus",
    admin: true,
  },
  { id: "history", label: "История изменений", icon: "book", admin: true },
  {
    id: "users",
    label: "Управление пользователями",
    icon: "users",
    admin: true,
  },
  { id: "settings", label: "Настройки", icon: "settings", admin: true },
];

const TITLES = {
  history: "История изменений",
  home: "Главная",
  directory: "Телефонный справочник",
  form: "Добавить пользователя",
  users: "Управление пользователями",
  settings: "Настройки",
};

function UserDialog({ user, onClose }) {
  const { units, subdivisions, departments, copy } = useDirectory();
  if (!user) return null;
  const rows = [
    ["ФИО", fullName(user)],
    ["Воинское звание", user.rank],
    ["Должность", user.position],
    ["Воинская часть", findUnit(units, user.unitId)?.name || "—"],
    [
      "Подразделение",
      findSubdivision(subdivisions, user.subdivisionId)?.name || "—",
    ],
    ["Отдел", departments.find((x) => x.id === user.departmentId)?.name],
    ["Почта", user.email],
    ["Внутренний номер", user.internalPhone || "—"],
    [
      "Мобильный номер",
      user.mobilePhone ? formatMobile(user.mobilePhone) : "—",
    ],
  ];
  return (
    <Modal
      title="Карточка пользователя"
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-primary" onClick={onClose}>
          Закрыть
        </button>
      }
    >
      {user.photo && (
        <img src={user.photo} className="portrait" alt="Фото сотрудника" />
      )}
      <dl className="details">
        {rows
          .filter((x) => x[1])
          .map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                {value}{" "}
                {value !== "—" && /номер|Почта/.test(label) && (
                  <button className="text-btn" onClick={() => copy(value)}>
                    Копировать
                  </button>
                )}
              </dd>
            </div>
          ))}
      </dl>
    </Modal>
  );
}

function Shell({ session }) {
  const directory = useDirectory();
  const [page, setPage] = useState("home");
  const [query, setQuery] = useState("");
  const [returnPage, setReturn] = useState("directory");
  const [editId, setEditId] = useState(null);
  const [navOpen, setNavOpen] = useState(false);
  const [viewUser, setViewUser] = useState(null);
  const [activity, setActivity] = useState(null);
  const latest = useRef(0);

  function recordActivity(id) {
    const request = ++latest.current;
    const path = id ? "activity?card=" + encodeURIComponent(id) : "activity";
    api(path, {}).then(result => {
      if (request === latest.current) setActivity(result);
    }).catch(() => {
      if (request === latest.current) setActivity({ error: true });
    });
  }

  useEffect(() => {
    recordActivity();
  }, [page]);

  function showCard(user) {
    setViewUser(user);
    recordActivity(user.id);
  }

  const [deleteTarget, setDeleteTarget] = useState(null);

  useEffect(() => {
    document.title = `${TITLES[page]} — ${directory.settings.systemName}`;
  }, [page, directory.settings.systemName]);

  useEffect(() => {
    if (!navOpen) return;
    const desktop = window.matchMedia("(min-width: 861px)");
    const close = () => setNavOpen(false);
    const escape = (event) => {
      if (event.key === "Escape") close();
    };
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = "hidden";
    document.querySelector(".sidebar .active")?.focus({ preventScroll: true });
    desktop.addEventListener("change", close);
    document.addEventListener("keydown", escape);
    return () => {
      root.style.overflow = previous;
      desktop.removeEventListener("change", close);
      document.removeEventListener("keydown", escape);
      document.querySelector(".menu-btn")?.focus({ preventScroll: true });
    };
  }, [navOpen]);

  function openPage(id) {
    if (id === "form") {
      setReturn(page === "users" ? "users" : "directory");
      setEditId(null);
    }
    setPage(id);
    setNavOpen(false);
  }

  const isAdmin = session.role === "admin";
  const canEdit = isAdmin || session.role === "editor";

  const allowed = (id) =>
    isAdmin || ["home", "directory"].includes(id) || (canEdit && id === "form");
  const restricted = !allowed(page);
  return (
    <div className="app">
      <aside id="navigation" className={navOpen ? "sidebar open" : "sidebar"}>
        <div className="brand">
          <div className="brand-mark">ТС</div>
          <div>
            <strong>{directory.settings.systemName}</strong>
            <span>{directory.settings.organization}</span>
          </div>
        </div>
        <nav className="nav">
          {NAV.filter((item) => allowed(item.id)).map((item) => (
            <button
              key={item.id}
              type="button"
              className={page === item.id ? "nav-item active" : "nav-item"}
              aria-current={page === item.id ? "page" : undefined}
              onClick={() => openPage(item.id)}
            >
              <Icon name={item.icon} />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <span className={isAdmin ? "role admin" : "role"}>
            {roles[session.role]}
          </span>
          <b>{session.displayName}</b>
        </div>
      </aside>
      {navOpen ? (
        <button
          type="button"
          className="scrim"
          aria-label="Закрыть меню"
          onClick={() => setNavOpen(false)}
        />
      ) : null}

      <div className="workspace" inert={navOpen ? "" : undefined}>
        <header className="topbar">
          <button
            type="button"
            className="icon-btn menu-btn"
            aria-label="Открыть меню"
            aria-controls="navigation"
            aria-expanded={navOpen}
            onClick={() => setNavOpen(true)}
          >
            <Icon name="menu" />
          </button>
          <div>
            <h1>
              {page === "form" && editId
                ? "Редактирование пользователя"
                : TITLES[page]}
            </h1>
          </div>
          <div className="top-actions">
            <span className="who">{session.displayName}</span>
            <Theme />
            <button
              type="button"
              className="btn btn-ghost btn-small"
              aria-label="Выйти"
              onClick={logout}
            >
              <Icon name="logout" />
              <span>Выйти</span>
            </button>
          </div>
        </header>
        <main className="content">
          {restricted ? (
            <Forbidden onBack={() => openPage("directory")} />
          ) : null}
          {!restricted && page === "home" ? (
            <Home
              activity={activity}
              query={query}
              onQuery={setQuery}
              onOpenDirectory={() => {
                directory.setFilters({});
                openPage("directory");
              }}
              onView={showCard}
              onCreate={() => openPage("form")}
              isAdmin={canEdit}
            />
          ) : null}
          {!restricted && page === "directory" ? (
            <Directory
              title="Телефонный справочник"
              lead="Контакты военнослужащих и сотрудников."
              query={query}
              onQuery={setQuery}
              isAdmin={canEdit}
              onCreate={() => openPage("form")}
              onView={showCard}
              onEdit={(user) => {
                setReturn(page);
                setEditId(user.id);
                setPage("form");
              }}
              onDelete={isAdmin ? setDeleteTarget : null}
            />
          ) : null}
          {!restricted && page === "form" ? (
            <UserForm
              key={editId || "new"}
              editId={editId}
              isAdmin={isAdmin}
              onCancel={() => openPage(returnPage)}
              onSaved={() => openPage(returnPage)}
            />
          ) : null}
          {!restricted && page === "users" ? (
            <Directory
              title="Управление пользователями"
              lead="Добавление, изменение и удаление записей."
              query={query}
              onQuery={setQuery}
              isAdmin
              onCreate={() => openPage("form")}
              onView={showCard}
              onEdit={(user) => {
                setReturn(page);
                setEditId(user.id);
                setPage("form");
              }}
              onDelete={isAdmin ? setDeleteTarget : null}
            />
          ) : null}
          {isAdmin && page === "history" && <History />}
          {!restricted && page === "settings" ? (
            <Settings session={session} onLogout={logout} />
          ) : null}
        </main>
      </div>

      {directory.busy && (
        <div role="status" className="saving">
          Сохранение…
        </div>
      )}
      <UserDialog
        user={directory.users.find((x) => x.id === viewUser?.id)}
        onClose={() => setViewUser(null)}
      />
      {deleteTarget ? (
        <Modal
          title="Удалить пользователя"
          onClose={() => setDeleteTarget(null)}
          footer={
            <>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setDeleteTarget(null)}
              >
                Отменить
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  directory.deleteUser(deleteTarget.id);
                  setDeleteTarget(null);
                }}
              >
                Удалить
              </button>
            </>
          }
        >
          <p>
            Удалить запись {fullName(deleteTarget)}? Восстановить её можно
            только из резервной копии.
          </p>
        </Modal>
      ) : null}

      <div className="toasts" aria-live="polite">
        {directory.toasts.map((toast) => (
          <button
            type="button"
            key={toast.id}
            className={`toast ${toast.tone}`}
            onClick={() => directory.dismissToast(toast.id)}
          >
            {toast.message}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <Gate>
      {(session, data) => (
        <DirectoryProvider initial={data} session={session}>
          <Shell session={session} />
        </DirectoryProvider>
      )}
    </Gate>
  );
}
