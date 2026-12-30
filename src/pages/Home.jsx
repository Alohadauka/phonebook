import {
  compareByName,
  findSubdivision,
  fullName,
  phoneCount,
  positionCount,
  userMatches,
} from "../data";
import { useDirectory } from "../store";
import { Icon } from "../ui";

export default function Home({
  activity,
  query,
  onQuery,
  onOpenDirectory,
  onView,
  onCreate,
  isAdmin,
}) {
  const { users, departments, units, subdivisions } = useDirectory();
  const found = users
    .filter((user) =>
      userMatches(user, query, units, subdivisions, departments),
    )
    .sort(compareByName);
  const recent = [...users]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 5);
  const stats = [
    { label: "Пользователи", value: users.length },
    { label: "Воинские подразделения", value: subdivisions.length },
    { label: "Должности", value: positionCount(users) },
    { label: "Телефонные номера", value: phoneCount(users) },
  ];

  const days = activity?.days || [];
  const dailyPeak = Math.max(1, ...days.map(day => day.count));
  const popular = (activity?.popular || []).map(({ id, count }) => ({
    user: users.find(user => user.id === id), count,
  })).filter(row => row.user);
  const status = !activity ? "Загрузка…" : activity.error ? "Статистика недоступна" : null;
  const now = new Date();
  const months = Array.from({ length: 6 }, (_, i) => {
    const date = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1);
    const end = new Date(date.getFullYear(), date.getMonth() + 1, 1);
    const count = users.filter(u => u.createdAt >= date && u.createdAt < end).length;
    return { label: date.toLocaleDateString("ru", { month: "short" }), count };
  });
  const peak = Math.max(1, ...months.map(m => m.count));

  return (
    <div className="stack dashboard">
      <section className="stats">
        {stats.map((item) => (
          <article className="stat" key={item.label}>
            <span>{item.label}</span>
            <strong>{item.value}</strong>
          </article>
        ))}
      </section>

      <section className="card search-card">
        <div className="section-head">
          <div>
            <h2>Поиск по справочнику</h2>
            <p>ФИО, воинское звание, должность или номер телефона</p>
          </div>
          {isAdmin ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={onCreate}
            >
              <Icon name="plus" />
              Добавить пользователя
            </button>
          ) : null}
        </div>
        <label className="search-large">
          <Icon name="search" />
          <input
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            placeholder="Начните вводить фамилию, звание, должность или телефон"
            aria-label="Поиск по ФИО, званию, должности и номеру телефона"
          />
          {query && (
            <button
              className="icon-btn"
              type="button"
              aria-label="Очистить поиск"
              onClick={() => onQuery("")}
            >
              <Icon name="x" />
            </button>
          )}
        </label>
        {query.trim() ? (
          <div className="search-results">
            <div className="results-head">
              <span>Найдено: {found.length}</span>
              <button
                type="button"
                className="text-btn"
                onClick={onOpenDirectory}
              >
                Открыть в справочнике
              </button>
            </div>
            {found.slice(0, 6).map((user) => (
              <button
                type="button"
                className="result-row"
                key={user.id}
                onClick={() => onView(user)}
              >
                <span>
                  <strong>{fullName(user)}</strong>
                  <small>
                    {user.rank} · {user.position}
                  </small>
                </span>
                <em>
                  {user.internalPhone || user.mobilePhone}
                </em>
              </button>
            ))}
            {found.length === 0 ? (
              <p className="muted">
                Совпадений нет. Измените запрос или добавьте пользователя.
              </p>
            ) : null}
          </div>
        ) : null}
      </section>

      {!query.trim() && (
        <section className="split">
          <article className="card">
            <h2>Активность за 7 дней</h2>
            <small className="muted">Уникальные пользователи за день · UTC+5</small>
            {status ? <p className="muted">{status}</p> : (
              <div className="months daily">
                {days.map(({ date, count }) => (
                  <div key={date}>
                    <b>{count}</b>
                    <i style={{ height: 78 * count / dailyPeak }} />
                    <time dateTime={date}>{date.slice(8)}.{date.slice(5, 7)}</time>
                  </div>
                ))}
              </div>
            )}
          </article>
          <article className="card">
            <h2>Новые записи за полгода</h2>
            <div className="months">
              {months.map(m => (
                <div key={m.label}>
                  <b>{m.count}</b>
                  <i style={{ height: 78 * m.count / peak }} />
                  {m.label}
                </div>
              ))}
            </div>
          </article>
        </section>
      )}
      {!query.trim() && (
        <section className="card">
          <h2>Самые просматриваемые карточки</h2>
          <small className="muted">Уникальные пользователи за 7 дней</small>
          {!popular.length && <p className="muted">{status || "Пока нет просмотров"}</p>}
          <ol className="popular">
            {popular.map(({ user, count }) => (
              <li key={user.id}>
                <button type="button" onClick={() => onView(user)}>
                  <span>{fullName(user)}</span><b>{count}</b>
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}
      <section className="split">
        <article className="card">
          <h2>Последние изменения</h2>
          <ul className="plain-list">
            {!recent.length && <li className="muted">Пока нет записей</li>}
            {recent.map((user) => (
              <li key={user.id}>
                <button type="button" onClick={() => onView(user)}>
                  <strong>{fullName(user)}</strong>
                  <span>
                    {user.position} ·{" "}
                    {findSubdivision(subdivisions, user.subdivisionId)?.name}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </article>
        <article className="card">
          <h2>Состав по частям</h2>
          <ul className="bars">
            {units.map((unit) => {
              const count = users.filter(
                (user) => user.unitId === unit.id,
              ).length;
              const width = users.length
                ? (count / users.length) * 100
                : 0;
              return (
                <li key={unit.id}>
                  <div>
                    <span>{unit.name}</span>
                    <b>{count}</b>
                  </div>
                  <i style={{ width: `${width}%` }} />
                </li>
              );
            })}
          </ul>
          <p className="muted">
            Частей: {units.length}. Подразделений: {subdivisions.length}.
          </p>
        </article>
      </section>
    </div>
  );
}
