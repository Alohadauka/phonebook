import { useState, useEffect } from "react";
import { api } from "./auth";
import { Modal } from "./ui";
import { uid } from "./data";
import { useDirectory } from "./store";

export function Departments({ isAdmin }) {
  const { departments, users, commit, notify, busy } = useDirectory();
  const [name, set] = useState(""),
    [id, edit] = useState("");
  async function submit(e) {
    e.preventDefault();
    if (!name.trim()) return notify("Укажите название отдела", "danger");
    const item = { name: name.trim(), id: id || uid() };
    if (
      await commit((s) => ({
        ...s,
        departments: id
          ? s.departments.map((x) => (x.id === id ? item : x))
          : [...s.departments, item],
      }))
    ) {
      set("");
      edit("");
      notify("Отдел сохранён");
    }
  }
  return (
    <section className="stack">
      <form className="card form-card" onSubmit={submit}>
        <label className="field">
          Название отдела
          <input
            required
            maxLength={256}
            value={name}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <div className="form-actions">
          <button disabled={busy} className="btn btn-primary">
            {id ? "Сохранить" : "Добавить отдел"}
          </button>
          {id && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                edit("");
                set("");
              }}
            >
              Отмена
            </button>
          )}
        </div>
      </form>
      <article className="card">
        {!departments.length && "Отделы ещё не добавлены"}
        {departments.map((x) => (
          <div key={x.id} className="section-head">
            <b>{x.name}</b>
            <div className="row-actions">
              <button
                className="btn btn-ghost"
                onClick={() => {
                  edit(x.id);
                  set(x.name);
                }}
              >
                Изменить
              </button>
              {isAdmin && (
                <button
                  className="btn btn-danger"
                  onClick={async () => {
                    if (users.some((u) => u.departmentId === x.id))
                      return notify(
                        "Сначала перенесите сотрудников отдела",
                        "danger",
                      );
                    if (
                      confirm("Удалить отдел «" + x.name + "»?") &&
                      (await commit((s) => ({
                        ...s,
                        departments: s.departments.filter((d) => d.id !== x.id),
                      })))
                    ) {
                      if (id === x.id) {
                        edit("");
                        set("");
                      }
                      notify("Отдел удалён");
                    }
                  }}
                >
                  Удалить
                </button>
              )}
            </div>
          </div>
        ))}
      </article>
    </section>
  );
}
export function History() {
  const [rows, set] = useState([]),
    { notify } = useDirectory();
  async function load(before) {
    try {
      const next = await api("history" + (before ? "?before=" + before : ""));
      set(before ? [...rows, ...next] : next);
      if (!next.length) notify("Других событий нет");
    } catch (e) {
      notify(e.message, "danger");
    }
  }
  useEffect(() => {
    load();
  }, []);
  return (
    <article className="card">
      <button className="btn btn-ghost" onClick={() => load()}>
        Обновить
      </button>
      <ul className="plain-list">
        {rows.map((r) => (
          <li key={r.id}>
            <small>
              {new Date(r.at).toLocaleString("ru")} · {r.actor}
            </small>
            <div>{r.action}</div>
          </li>
        ))}
      </ul>
      {rows.length >= 100 && (
        <button className="btn btn-ghost" onClick={() => load(rows.at(-1).id)}>
          Показать ещё
        </button>
      )}
    </article>
  );
}

const groupTitles = {
  units: "Воинские части",
  subdivisions: "Подразделения",
  departments: "Отделы",
};

function PlannedStructure({ additions }) {
  return (
    <div className="import-structure">
      <strong>Новые элементы справочника</strong>
      <div className="import-names">
        {Object.entries(groupTitles).map(
          ([key, label]) =>
            additions[key].length > 0 && (
              <div key={key}>
                <b>
                  {label} · {additions[key].length}
                </b>
                <ul>
                  {additions[key].map((item, i) => (
                    <li key={i}>
                      {item.name}
                      {item.unit && " (часть " + item.unit + ")"}
                    </li>
                  ))}
                </ul>
              </div>
            ),
        )}
      </div>
    </div>
  );
}

function ConfirmImport({ preview, summary, onClose, onApply }) {
  return (
    <Modal
      title="Подтверждение импорта"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            autoFocus
            className="btn btn-ghost"
            onClick={onClose}
          >
            Отмена
          </button>
          <button type="button" className="btn btn-primary" onClick={onApply}>
            Подтвердить импорт
          </button>
        </>
      }
    >
      <div className="import-confirm">
        <p>
          Подтверждаете ли вы импорт данных из файла «{preview.file.name}» в
          телефонный справочник?
        </p>
        <dl className="import-counts">
          <div>
            <dt>Новые записи сотрудников</dt>
            <dd>{summary.add}</dd>
          </div>
          <div>
            <dt>Обновляемые записи</dt>
            <dd>{summary.update}</dd>
          </div>
          <div>
            <dt>Без изменений</dt>
            <dd>{summary.same}</dd>
          </div>
        </dl>
        {summary.expand && (
          <>
            <p>
              При импорте система создаст перечисленные ниже элементы
              справочника. Проверьте их наименования перед подтверждением.
            </p>
            <PlannedStructure additions={preview.additions} />
          </>
        )}
        {summary.update > 0 && (
          <p>
            Данные из файла заменят прежние сведения в обновляемых записях.
            Пустые ячейки очистят соответствующие поля.
          </p>
        )}
        <p>
          После подтверждения изменения будут доступны всем пользователям
          справочника.
        </p>
      </div>
    </Modal>
  );
}

export function Exchange() {
  const { notify, setSnapshot, version } = useDirectory();
  const [busy, wait] = useState(false),
    [preview, set] = useState(null);
  const [confirming, showConfirmation] = useState(false);
  const summary = preview && {
    add: preview.rows.filter((r) => !r.error && r.action === "Новая запись")
      .length,
    update: preview.rows.filter((r) => !r.error && r.action === "Обновление")
      .length,
    same: preview.rows.filter((r) => !r.error && r.action === "Без изменений")
      .length,
    errors: preview.rows.filter((r) => r.error).length,
    expand: Object.values(preview.additions).some((items) => items.length > 0),
  };
  async function run(func) {
    if (busy) return;
    wait(true);
    try {
      await func();
    } catch (e) {
      notify(e.message, "danger");
    } finally {
      wait(false);
    }
  }
  async function upload(file, apply = false) {
    const body = new FormData();
    body.append("file", file);
    if (!apply) set(null);
    const params = new URLSearchParams({
      version: apply ? preview.version : version,
      apply,
      overwrite: apply && summary.update > 0,
      create_missing: apply && summary.expand,
    });
    const data = await api("import?" + params, body);
    if (apply) {
      setSnapshot(data);
      set(null);
      notify("Импорт завершён");
    } else set({ ...data, file, version });
  }
  return (
    <section className="card stack">
      <h2>Обмен данными</h2>
      <p>
        В поле «ФИО» укажите фамилию, имя и отчество через пробел.
        В поле «Номер телефона» укажите внутренний или мобильный номер.
        Если есть оба, разделите их знаком «/». Орган управления соответствует
        подразделению. Для новых сотрудников оставьте ID пустым. Если в файле указаны
        отсутствующие части, подразделения или отделы, система предложит создать
        их после подтверждения.
      </p>
      <div className="form-actions">
        {["xlsx", "csv"].map((fmt) => (
          <a
            key={fmt}
            className="btn btn-ghost"
            href={"/api/export/" + fmt + "?template=true"}
            download
          >
            Шаблон {fmt.toUpperCase()}
          </a>
        ))}
      </div>
      <div className="form-actions">
        {["xlsx", "csv"].map((fmt) => (
          <a
            key={fmt}
            className="btn btn-ghost"
            href={"/api/export/" + fmt}
            download
          >
            Экспорт {fmt.toUpperCase()}
          </a>
        ))}
        <label className="btn btn-primary file-btn">
          Импорт Excel или CSV
          <input
            disabled={busy}
            type="file"
            accept=".xlsx,.csv"
            onChange={(e) => {
              const file = e.target.files[0];
              e.target.value = "";
              if (file) run(() => upload(file));
            }}
          />
        </label>
      </div>
      {busy && <p role="status">Обработка данных…</p>}
      {preview && (
        <>
          <h2>Предпросмотр · {preview.rows.length} строк</h2>
          <p>
            Новых записей: {summary.add}. Обновлений: {summary.update}. Без
            изменений: {summary.same}. Ошибок: {summary.errors}.
          </p>
          {summary.errors > 0 ? (
            <p role="alert">
              Импорт приостановлен. Исправьте указанные ошибки и повторно
              загрузите файл.
            </p>
          ) : (
            summary.expand && <PlannedStructure additions={preview.additions} />
          )}
          <div className="table-wrap preview">
            <table className="table">
              <thead>
                <tr>
                  <th>Строка</th>
                  <th>Результат</th>
                  {preview.headers.map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.line}>
                    <td>{r.line}</td>
                    <td>
                      {r.error ? <span role="alert">{r.error}</span> : r.action}
                    </td>
                    {r.values.map((v, i) => (
                      <td key={i}>{v}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="form-actions">
            <button
              disabled={busy || summary.errors > 0}
              className="btn btn-primary"
              onClick={() => showConfirmation(true)}
            >
              {summary.expand && !summary.errors
                ? "Принудительный импорт"
                : "Применить импорт"}
            </button>
            {confirming && (
              <ConfirmImport
                preview={preview}
                summary={summary}
                onClose={() => showConfirmation(false)}
                onApply={() => {
                  showConfirmation(false);
                  run(() => upload(preview.file, true));
                }}
              />
            )}
            <button
              disabled={busy}
              className="btn btn-ghost"
              onClick={() => set(null)}
            >
              Отмена
            </button>
          </div>
        </>
      )}
      <button
        className="btn btn-ghost"
        disabled={busy}
        onClick={() =>
          run(async () => {
            const result = await api("backup", {});
            notify("Копия на сервере в папке backups: " + result.name);
          })
        }
      >
        Создать резервную копию
      </button>
    </section>
  );
}
