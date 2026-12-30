import { api } from "./auth";
import { createContext, useContext, useState, useEffect, useRef } from "react";
import { normalizeUser, uid } from "./data";

const DirectoryContext = createContext(null);

const clean = (value) => value.trim().replace(/\s+/g, " ");
const same = (a, b) => clean(a).toLowerCase() === clean(b).toLowerCase();

export function DirectoryProvider({ children, initial, session }) {
  const [snapshot, setSnapshot] = useState(initial);
  const [toasts, setToasts] = useState([]);

  const { state, version } = snapshot;
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [filters, setFilters] = useState({});
  useEffect(() => {
    let active = true;
    const timer = setInterval(async () => {
      try {

        if (
          !active ||
          lock.current ||
          document.querySelector("main.content form, .modal, .preview")
        )
          return;
        if ((await api("version")) !== version) {
          const next = await api("data");
          if (
            active &&
            !lock.current &&
            !document.querySelector("main.content form, .modal, .preview")
          )
            setSnapshot(next);
        }
      } catch {
        if (active) notify("Нет связи с сервером", "danger");
      }
    }, 12000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [version, session]);
  async function copy(value) {
    try {
      if (navigator.clipboard?.writeText)
        await navigator.clipboard.writeText(value);
      else {
        const el = document.createElement("textarea");
        el.value = value;
        el.style.position = "fixed";
        document.body.append(el);
        el.select();
        try {
          if (!document.execCommand("copy")) throw Error();
        } finally {
          el.remove();
        }
      }
      notify("Скопировано");
    } catch {
      window.prompt("Скопируйте значение", value);
    }
  }
  async function commit(change) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    const next = typeof change === "function" ? change(state) : change;
    try {
      const result = await api("data", { version, state: next }, "PUT");
      setSnapshot(result);
      return true;
    } catch (e) {
      notify(e.message, "danger");
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function notify(message, tone = "success") {
    const id = uid();
    setToasts((list) => [...list, { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((list) => list.filter((item) => item.id !== id));
    }, 3400);
  }

  function dismissToast(id) {
    setToasts((list) => list.filter((item) => item.id !== id));
  }

  async function addUser(form) {
    const user = {
      id: uid(),
      ...normalizeUser(form),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    if (
      !(await commit((current) => ({
        ...current,
        users: [user, ...current.users],
      })))
    )
      return { error: "Изменения не сохранены" };
    notify("Пользователь сохранён");
    return user;
  }

  async function updateUser(id, form) {
    if (
      !(await commit((current) => ({
        ...current,
        users: current.users.map((user) =>
          user.id === id
            ? { ...user, ...normalizeUser(form), updatedAt: Date.now() }
            : user,
        ),
      })))
    )
      return { error: "Изменения не сохранены" };
    notify("Данные пользователя обновлены");
  }

  async function deleteUser(id) {
    if (
      !(await commit((current) => ({
        ...current,
        users: current.users.filter((user) => user.id !== id),
      })))
    )
      return { error: "Изменения не сохранены" };
    notify("Запись удалена");
  }

  async function addUnit(name) {
    const trimmed = name.trim();
    if (!trimmed) return { error: "Укажите название" };
    if (state.units.some((unit) => same(unit.name, trimmed)))
      return { error: "Такая воинская часть уже есть" };
    if (
      !(await commit((current) => ({
        ...current,
        units: [...current.units, { id: uid(), name: trimmed }],
      })))
    )
      return { error: "Изменения не сохранены" };
    notify("Воинская часть добавлена");
    return { ok: true };
  }

  async function updateUnit(id, name) {
    const trimmed = name.trim();
    if (!trimmed) return { error: "Укажите название" };
    if (
      state.units.some((unit) => unit.id !== id && same(unit.name, trimmed))
    ) {
      return { error: "Такая воинская часть уже есть" };
    }
    if (
      !(await commit((current) => ({
        ...current,
        units: current.units.map((unit) =>
          unit.id === id ? { ...unit, name: trimmed } : unit,
        ),
      })))
    )
      return { error: "Изменения не сохранены" };
    notify("Название обновлено");
    return { ok: true };
  }

  async function deleteUnit(id) {
    const linked =
      state.subdivisions.some((item) => item.unitId === id) ||
      state.users.some((user) => user.unitId === id);
    if (linked) {
      notify("Сначала перенесите подразделения и пользователей", "danger");
      return false;
    }
    if (
      !(await commit((current) => ({
        ...current,
        units: current.units.filter((unit) => unit.id !== id),
      })))
    )
      return { error: "Изменения не сохранены" };
    notify("Воинская часть удалена");
    return true;
  }

  async function addSubdivision(name, unitId) {
    const trimmed = name.trim();
    if (!trimmed) return { error: "Укажите название" };
    if (!unitId) return { error: "Выберите воинскую часть" };
    if (
      state.subdivisions.some(
        (item) =>
          item.unitId === unitId &&
          item.name.toLowerCase() === trimmed.toLowerCase(),
      )
    ) {
      return { error: "Такое подразделение уже есть в этой части" };
    }
    if (
      !(await commit((current) => ({
        ...current,
        subdivisions: [
          ...current.subdivisions,
          { id: uid(), name: trimmed, unitId },
        ],
      })))
    )
      return { error: "Изменения не сохранены" };
    notify("Подразделение добавлено");
    return { ok: true };
  }

  async function updateSubdivision(id, name, unitId) {
    const trimmed = name.trim();
    if (!trimmed) return { error: "Укажите название" };
    if (!unitId) return { error: "Выберите воинскую часть" };
    if (
      state.subdivisions.some(
        (item) =>
          item.id !== id && item.unitId === unitId && same(item.name, trimmed),
      )
    ) {
      return { error: "Такое подразделение уже есть в этой части" };
    }
    if (
      !(await commit((current) => ({
        ...current,
        subdivisions: current.subdivisions.map((item) =>
          item.id === id ? { ...item, name: trimmed, unitId } : item,
        ),
        users: current.users.map((user) =>
          user.subdivisionId === id
            ? { ...user, unitId, updatedAt: Date.now() }
            : user,
        ),
      })))
    )
      return { error: "Изменения не сохранены" };
    notify("Подразделение обновлено");
    return { ok: true };
  }

  async function deleteSubdivision(id) {
    if (state.users.some((user) => user.subdivisionId === id)) {
      notify("Сначала переназначьте пользователей", "danger");
      return false;
    }
    if (
      !(await commit((current) => ({
        ...current,
        subdivisions: current.subdivisions.filter((item) => item.id !== id),
      })))
    )
      return { error: "Изменения не сохранены" };
    notify("Подразделение удалено");
    return true;
  }

  async function assignUser(userId, subdivisionId) {
    const subdivision = state.subdivisions.find(
      (item) => item.id === subdivisionId,
    );
    if (!subdivision) return;
    if (
      !(await commit((current) => ({
        ...current,
        users: current.users.map((user) =>
          user.id === userId
            ? {
                ...user,
                subdivisionId,
                unitId: subdivision.unitId,
                updatedAt: Date.now(),
              }
            : user,
        ),
      })))
    )
      return { error: "Изменения не сохранены" };
    notify("Пользователь привязан к подразделению");
  }

  async function updateSettings(patch) {
    if (
      !(await commit((current) => ({
        ...current,
        settings: { ...current.settings, ...patch },
      })))
    )
      return { error: "Изменения не сохранены" };
    notify("Настройки сохранены");
  }

  async function replaceState(next) {
    try {
      await api("backup", {});
    } catch {
      notify("Не удалось создать копию", "danger");
      return;
    }
    if (!(await commit(next))) return { error: "Изменения не сохранены" };
    notify("Данные справочника обновлены");
  }

  const value = {
    ...state,
    toasts,
    copy,
    busy,
    filters,
    setFilters,
    commit,
    version,
    setSnapshot,
    dismissToast,
    notify,
    addUser,
    updateUser,
    deleteUser,
    addUnit,
    updateUnit,
    deleteUnit,
    addSubdivision,
    updateSubdivision,
    deleteSubdivision,
    assignUser,
    updateSettings,
    replaceState,
  };

  return (
    <DirectoryContext.Provider value={value}>
      {children}
    </DirectoryContext.Provider>
  );
}

export function useDirectory() {
  const value = useContext(DirectoryContext);
  if (!value) throw new Error("DirectoryProvider is missing");
  return value;
}
