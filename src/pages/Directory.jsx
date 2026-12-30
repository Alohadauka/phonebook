import { useMemo, useEffect } from "react";
import {
  compareByName,
  findSubdivision,
  formatMobile,
  fullName,
  userMatches,
} from "../data";
import { useDirectory } from "../store";
import { Empty, Icon } from "../ui";

export function UserTable({ users, isAdmin, onView, onEdit, onDelete }) {
  const { departments, subdivisions, copy } = useDirectory();
  if (users.length === 0) {
    return (
      <Empty
        title="Ничего не найдено"
        text="Измените условия поиска или добавьте пользователя."
      />
    );
  }

  return (
    <div className="table-wrap">
      <table className="table contacts">
        <thead>
          <tr>
            <th>Орган управления</th>
            <th>Должность</th>
            <th>Воинское звание</th>
            <th>ФИО</th>
            <th>Номер телефона</th>
            <th aria-label="Действия" />
          </tr>
        </thead>
        <tbody>
          {users.map((user) => (
            <tr key={user.id}>
              <td data-label="Орган управления">
                {findSubdivision(subdivisions, user.subdivisionId)?.name ||
                  departments.find(d => d.id === user.departmentId)?.name || "—"}
              </td>
              <td data-label="Должность">{user.position || "—"}</td>
              <td data-label="Воинское звание">{user.rank || "—"}</td>
              <td className="name" data-label="ФИО">
                <button type="button" className="contact-name" onClick={() => onView(user)}>
                  {fullName(user)}
                </button>
              </td>
              <td data-label="Номер телефона">
                <div className="phones">
                  {user.internalPhone ? (
                    <span>Внутр. {user.internalPhone}</span>
                  ) : null}
                  {user.mobilePhone ? (
                    <a href={`tel:${user.mobilePhone.replace(/[^\d+]/g, "")}`}>
                      Моб. {formatMobile(user.mobilePhone)}
                    </a>
                  ) : null}
                  {user.cityPhone && <span>Гор. {user.cityPhone}</span>}
                  {(user.internalPhone || user.mobilePhone || user.cityPhone) && (
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() =>
                      copy(
                        [user.internalPhone, user.cityPhone, user.mobilePhone]
                          .filter(Boolean)
                          .join(", "),
                      )
                    }
                  >
                    Копировать
                  </button>)}
                  {!user.internalPhone && !user.mobilePhone && !user.cityPhone
                    ? "—"
                    : null}
                </div>
              </td>
              <td>
                <div className="row-actions">
                  <button
                    type="button"
                    className="icon-btn"
                    title="Просмотр"
                    aria-label="Просмотр"
                    onClick={() => onView(user)}
                  >
                    <Icon name="eye" />
                  </button>
                  {isAdmin ? (
                    <>
                      <button
                        type="button"
                        className="icon-btn"
                        title="Редактировать"
                        aria-label="Редактировать"
                        onClick={() => onEdit(user)}
                      >
                        <Icon name="pencil" />
                      </button>
                      {onDelete && (
                        <button
                          type="button"
                          className="icon-btn danger"
                          title="Удалить"
                          aria-label="Удалить"
                          onClick={() => onDelete(user)}
                        >
                          <Icon name="trash" />
                        </button>
                      )}
                    </>
                  ) : null}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Directory({
  query,
  onQuery,
  isAdmin,
  onCreate,
  onView,
  onEdit,
  onDelete,
  title,
  lead,
}) {
  const { users, departments, units, subdivisions } = useDirectory();
  const { filters, setFilters } = useDirectory();
  const {
    unitId = "",
    subdivisionId = "",
    rank = "",
    departmentId = "",
    reverse = false,
  } = filters;
  const change = (patch) => setFilters((old) => ({ ...old, ...patch }));
  const subdivisionOptions = subdivisions.filter(
    (item) => !unitId || item.unitId === unitId,
  );
  const ranks = [
    ...new Set(users.map((user) => user.rank).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b, "ru"));

  useEffect(() => {
    const patch = {};
    if (unitId && !units.some((x) => x.id === unitId)) patch.unitId = "";
    if (departmentId && !departments.some((x) => x.id === departmentId))
      patch.departmentId = "";
    if (
      subdivisionId &&
      !subdivisionOptions.some((x) => x.id === subdivisionId)
    )
      patch.subdivisionId = "";
    if (rank && !ranks.includes(rank)) patch.rank = "";
    if (Object.keys(patch).length) change(patch);
  }, [filters, units, departments, subdivisions, users]);
  const visible = useMemo(
    () =>
      users
        .filter((user) =>
          userMatches(user, query, units, subdivisions, departments),
        )
        .filter((user) => !unitId || user.unitId === unitId)
        .filter(
          (user) => !subdivisionId || user.subdivisionId === subdivisionId,
        )
        .filter((user) => !rank || user.rank === rank)
        .filter((user) => !departmentId || user.departmentId === departmentId)
        .sort((a, b) => compareByName(a, b) * (reverse ? -1 : 1)),
    [
      users,
      query,
      units,
      subdivisions,
      unitId,
      subdivisionId,
      rank,
      departmentId,
      departments,
      reverse,
    ],
  );

  return (
    <section className="card table-card">
      <div className="section-head">
        <div>
          <h2>{title}</h2>
          <p>
            {lead} Показано: {visible.length}
          </p>
        </div>
        {isAdmin ? (
          <button type="button" className="btn btn-primary" onClick={onCreate}>
            <Icon name="plus" />
            Добавить пользователя
          </button>
        ) : null}
      </div>
      <div className="filters">
        <label className="search-compact">
          <Icon name="search" />
          <input
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            placeholder="ФИО, звание, должность, телефон"
            aria-label="Поиск по справочнику"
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
        <select
          value={unitId}
          aria-label="Фильтр по воинской части"
          onChange={(event) => {
            change({ unitId: event.target.value, subdivisionId: "" });
          }}
        >
          <option value="">Все части</option>
          {units.map((unit) => (
            <option key={unit.id} value={unit.id}>
              {unit.name}
            </option>
          ))}
        </select>
        <select
          value={subdivisionId}
          aria-label="Фильтр по подразделению"
          onChange={(event) => change({ subdivisionId: event.target.value })}
        >
          <option value="">Все подразделения</option>
          {subdivisionOptions.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        <select
          value={rank}
          aria-label="Фильтр по званию"
          onChange={(event) => change({ rank: event.target.value })}
        >
          <option value="">Все звания</option>
          {ranks.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
        <select
          aria-label="Отдел"
          value={departmentId}
          onChange={(e) => change({ departmentId: e.target.value })}
        >
          <option value="">Все отделы</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="text-btn"
          onClick={() => change({ reverse: !reverse })}
        >
          {reverse ? "ФИО Я–А" : "ФИО А–Я"}
        </button>
        <button
          type="button"
          className="text-btn"
          onClick={() => {
            setFilters({});
            onQuery("");
          }}
        >
          Сбросить фильтры
        </button>
      </div>
      <UserTable
        users={visible}
        isAdmin={isAdmin}
        onView={onView}
        onEdit={onEdit}
        onDelete={onDelete}
      />
    </section>
  );
}
