import Theme from "./Theme";
import { useState, useEffect } from "react";

import { useDirectory } from "./store";
import { applyFont } from "./site";
export const roles = {
  blocked: "Нет доступа",
  viewer: "Только просмотр",
  editor: "Редактор",
  admin: "Администратор",
};
export async function api(path, body, method = body ? "POST" : "GET") {
  const form = body instanceof FormData;
  let r;
  try {
    r = await fetch("/api/" + path, {
      method,
      headers: {
        "X-Directory": "1",
        ...(!form && body ? { "Content-Type": "application/json" } : {}),
      },
      body: form ? body : JSON.stringify(body),
    });
  } catch {
    throw Error("Нет связи с сервером");
  }
  const result = await r.json().catch(() => null);
  if (!r.ok || result === null)
    throw Error(
      typeof result?.detail === "string"
        ? result.detail
        : "Ошибка сервера. Повторите запрос.",
    );
  return result;
}
function Credentials({ create = false, register = false, onDone }) {
  const [busy, setBusy] = useState(false),
    [error, fail] = useState(""),
    [show, toggle] = useState(false);
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget;
    setBusy(true);
    fail("");
    try {
      const values = Object.fromEntries(new FormData(form));
      if (register && values.password !== values.repeat)
        throw Error("Пароли не совпадают");
      delete values.repeat;
      if ((register || create) && !values.displayName.trim())
        throw Error("Укажите имя и фамилию");
      await api(create ? "accounts" : register ? "register" : "login", values);
      form.reset();
      onDone();
    } catch (e) {
      fail(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="credentials" onSubmit={submit}>
      {(register || create) && (
        <label className="field">
          Имя и фамилия
          <input name="displayName" required maxLength={80} />
        </label>
      )}
      {create && (
        <label className="field">
          Роль
          <select name="role" defaultValue="viewer">
            {Object.entries(roles).map(([key, text]) => (
              <option key={key} value={key}>
                {text}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="field">
        Логин
        <input
          autoFocus={!create && !register}
          name="login"
          required
          minLength={3}
          maxLength={40}
          autoComplete="username"
        />
      </label>
      <label className="field">
        Пароль
        <input
          name="password"
          type={show ? "text" : "password"}
          required
          minLength={10}
          maxLength={128}
          autoComplete={
            register || create ? "new-password" : "current-password"
          }
          placeholder="От 10 символов"
        />
      </label>
      {register && (
        <label className="field">
          Повторите пароль
          <input
            name="repeat"
            type={show ? "text" : "password"}
            required
            autoComplete="new-password"
          />
        </label>
      )}
      <button type="button" className="text-btn" onClick={() => toggle(!show)}>
        {show ? "Скрыть пароль" : "Показать пароль"}
      </button>
      {error && <p role="alert">{error}</p>}
      <button className="btn btn-primary" disabled={busy}>
        {busy
          ? "Подождите…"
          : create
            ? "Создать учётную запись"
            : register
              ? "Зарегистрироваться"
              : "Войти"}
      </button>
    </form>
  );
}
function Entry({ user }) {
  const [register, set] = useState(false);
  const pending = user.role === "pending";
  return (
    <main className="login-screen">
      <section className="login-card">
        <Theme />
        <div className="identity">
          <div className="brand-mark">ТС</div>Телефонный справочник
        </div>
        {user.role === "anonymous" ? (
          <>
            <div className="switcher">
              <button aria-pressed={!register} onClick={() => set(false)}>
                Вход
              </button>
              <button aria-pressed={register} onClick={() => set(true)}>
                Регистрация
              </button>
            </div>
            <h1>{register ? "Новая учётная запись" : "Вход в справочник"}</h1>
            <p>
              {register
                ? "После регистрации администратор проверит заявку и назначит роль."
                : "Введите логин и пароль."}
            </p>
            <Credentials
              key={String(register)}
              register={register}
              onDone={() => location.reload()}
            />
          </>
        ) : (
          <>
            <h1>{pending ? "Ожидает одобрения" : "Нет доступа"}</h1>
            <p>
              {pending
                ? "Заявка отправлена администратору. Когда вам назначат роль, страница обновится автоматически."
                : "Администратор не предоставил доступ. Обратитесь к нему для изменения роли."}
            </p>
            <p className="request-login">Логин · {user.login}</p>
            <div className="form-actions">
              <button
                className="btn btn-primary"
                onClick={() => location.reload()}
              >
                Проверить статус
              </button>
              <button className="btn btn-ghost" onClick={logout}>
                Выйти
              </button>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
export function Accounts({ session }) {
  const [list, set] = useState([]),
    { notify } = useDirectory();
  async function load() {
    try {
      set(
        (await api("accounts")).sort(
          (a, b) => Number(b.role === "pending") - Number(a.role === "pending"),
        ),
      );
    } catch (e) {
      notify(e.message, "danger");
    }
  }
  useEffect(() => {
    load();
    const timer = setInterval(load, 10000);
    return () => clearInterval(timer);
  }, []);
  const [busy, wait] = useState(false);
  async function change(a, role) {
    if (busy) return;
    const question = role
      ? "Назначить пользователю " + a.login + " роль «" + roles[role] + "»?"
      : "Удалить учётную запись " + a.login + "?";
    if (!confirm(question)) return;
    wait(true);
    try {
      await api(
        "accounts/" + encodeURIComponent(a.login),
        role ? { role } : undefined,
        role ? "PUT" : "DELETE",
      );
      notify(role ? "Роль изменена" : "Учётная запись удалена");
      await load();
    } catch (e) {
      notify(e.message, "danger");
    } finally {
      wait(false);
    }
  }
  const count = list.filter((a) => a.role === "pending").length;
  return (
    <section className="card access">
      <div className="section-head">
        <h2>Права доступа</h2>
        <button className="btn btn-ghost btn-small" onClick={load}>
          Обновить список
        </button>
      </div>
      <p className="pending-note">Заявок на рассмотрении · {count}</p>
      <p>
        Проверьте имя и логин заявителя, затем выберите роль. Чтобы отклонить
        заявку, выберите «Нет доступа».
      </p>
      <p>
        Редактор создаёт и изменяет карточки сотрудников. Управлять частями,
        подразделениями и отделами может только администратор.
      </p>
      {list.map((a) => (
        <div className="section-head" key={a.login}>
          <span>
            <b>{a.displayName}</b> · {a.login}{" "}
            {a.role === "pending" && (
              <small className="pending-badge">Ожидает одобрения</small>
            )}
          </span>
          <div className="account-actions">
            <select
              aria-label={"Роль " + a.login}
              value={a.role}
              disabled={busy || a.login === session.login}
              onChange={(e) => change(a, e.target.value)}
            >
              {a.role === "pending" && (
                <option disabled value="pending">
                  Назначить роль
                </option>
              )}
              {Object.entries(roles).map(([key, text]) => (
                <option key={key} value={key}>
                  {text}
                </option>
              ))}
            </select>
            {a.login !== session.login && (
              <button
                className="btn btn-danger btn-small"
                disabled={busy}
                onClick={() => change(a, null)}
              >
                Удалить
              </button>
            )}
          </div>
        </div>
      ))}
      <h2>Новая учётная запись</h2>
      <Credentials
        create
        onDone={() => {
          notify("Учётная запись добавлена");
          load();
        }}
      />
    </section>
  );
}
export async function logout() {
  try {
    await api("logout", {});
    location.reload();
  } catch (e) {
    alert(e.message);
  }
}
export function Gate({ children }) {
  const [info, set] = useState(null),
    [error, fail] = useState("");
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const user = await api("me");
        if (!active) return;
        applyFont(user.font);
        const data = !["viewer", "editor", "admin"].includes(user.role)
          ? null
          : await api("data");
        if (active) set([user, data]);
      } catch (e) {
        if (active) fail(e.message);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!info) return;
    let active = true;
    const current = info[0];
    function update({ detail }) {
      if (!active) return;
      set((old) => [{ ...old[0], ...detail }, old[1]]);
    }
    window.addEventListener("site-change", update);
    const timer = setInterval(async () => {
      try {
        const user = await api("me");
        if (!active) return;
        if (user.role !== current.role || user.login !== current.login)
          return location.reload();
        if (user.font !== current.font) {
          applyFont(user.font);
          update({ detail: user });
        }
      } catch {}
    }, 8000);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("site-change", update);
    };
  }, [info]);
  if (info?.[1]) return children(...info);
  if (info) return <Entry user={info[0]} />;
  return (
    <main className="login-screen">
      <section className="login-card">
        <Theme />
        {error ? (
          <>
            <p>{error}</p>
            <button
              className="btn btn-primary"
              onClick={() => location.reload()}
            >
              Повторить
            </button>
          </>
        ) : (
          <p role="status">Загрузка справочника…</p>
        )}
      </section>
    </main>
  );
}
