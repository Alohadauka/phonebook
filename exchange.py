import csv
import io
import zipfile
from copy import deepcopy
from uuid import uuid4

from fastapi import HTTPException, Response
from openpyxl import Workbook, load_workbook
from pydantic import ValidationError

from directory import Person, clean, digits, field_labels, matches

fields = dict(
    id="ID",
    lastName="Фамилия",
    firstName="Имя",
    middleName="Отчество",
    rank="Звание",
    position="Должность",
    unitId="Воинская часть",
    subdivisionId="Подразделение",
    departmentId="Отдел",
    internalPhone="Внутренний",
    cityPhone="Городской",
    mobilePhone="Мобильный",
    email="Почта",
    room="Кабинет",
    notes="Примечание",
)
columns = dict(
    subdivisionId="Орган управления",
    position="Должность",
    rank="Воинское звание",
    fullName="ФИО",
    phones="Номер телефона",
    unitId="Воинская часть",
    departmentId="Отдел",
    email="Почта",
    id="ID",
)


def unpack_contact(values):
    parts = values.pop("fullName").split(maxsplit=2)
    if len(parts) < 2:
        raise ValueError("Укажите фамилию и имя в колонке ФИО")
    values["lastName"], values["firstName"], values["middleName"] = (parts + [""])[:3]
    values["internalPhone"] = values["mobilePhone"] = ""
    for number in values.pop("phones").split("/"):
        number = number.strip()
        if not number:
            continue
        key = "internalPhone" if len(digits(number)) <= 8 else "mobilePhone"
        if values[key]:
            raise ValueError("Укажите один внутренний и один мобильный номер через /")
        values[key] = number


refs = {
    "unitId": "units",
    "subdivisionId": "subdivisions",
    "departmentId": "departments",
}


def errors(exc):
    def explain(e):
        key = e["loc"][-1] if e["loc"] else ""
        return str(
            e.get("ctx", {}).get("error")
            or "Проверьте поле «" + field_labels.get(key, "Данные") + "»"
        )

    return " · ".join(explain(e) for e in exc.errors()[:6])


def export(state, fmt, template):
    names = {k: {x["id"]: x["name"] for x in state[v]} for k, v in refs.items()}
    rows = [list(columns.values())]
    if not template:
        for u in sorted(state["users"], key=lambda x: x["lastName"].casefold()):
            row = dict(u)
            row["fullName"] = " ".join(filter(None, (u["lastName"], u["firstName"], u["middleName"])))
            row["phones"] = " / ".join(filter(None, (u["internalPhone"], u["mobilePhone"])))
            rows.append([names[k].get(row[k], "") if k in names else row[k] for k in columns])
    if fmt == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf, delimiter=";")
        for row in rows:
            writer.writerow(
                ["'" + s if s.startswith(("=", "-", "+", "@", "'")) else s for s in row]
            )
        raw = buf.getvalue().encode("utf-8-sig")
        mime = "text/csv"
    else:
        book = Workbook()
        sheet = book.active
        sheet.title = "Сотрудники"
        sheet.freeze_panes = "A2"
        for i, row in enumerate(rows, 1):
            for j, s in enumerate(row, 1):
                cell = sheet.cell(i, j, s)
                cell.data_type = "s"
                cell.number_format = "@"
                if i == 1:
                    sheet.column_dimensions[cell.column_letter].width = 38 if j in (1, 4, 5) else 25
                    sheet.column_dimensions[cell.column_letter].number_format = "@"
        buf = io.BytesIO()
        book.save(buf)
        raw = buf.getvalue()
        mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    filename = ("template" if template else "directory") + "." + fmt
    return Response(
        raw,
        media_type=mime,
        headers={"Content-Disposition": "attachment; filename=" + filename},
    )


def parse(raw, filename):
    if filename.lower().endswith(".csv"):
        try:
            text = raw.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = raw.decode("cp1251")
        delimiter = ";" if ";" in text.partition("\n")[0] else ","
        for row in csv.reader(io.StringIO(text), delimiter=delimiter, strict=True):
            yield [
                s[1:] if s.startswith(("'=", "'+", "'-", "'@", "''")) else s
                for s in row
            ]
    elif filename.lower().endswith(".xlsx"):
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            if sum(x.file_size for x in z.infolist()) > 48_000_000:
                raise ValueError()
        book = load_workbook(io.BytesIO(raw), read_only=True)
        sheet = book.active
        if (sheet.max_column or 0) > 100 or (sheet.max_row or 0) > 10001:
            raise ValueError()
        for row in sheet.iter_rows():
            yield [str(c.value if c.value is not None else "") for c in row]
        book.close()
    else:
        raise ValueError()


def prepare(state, raw, filename):
    try:
        source = parse(raw, filename)
        headers = [clean(h) for h in next(source)]
        schema = columns if clean("ФИО") in headers else fields
        if len(headers) != len(set(headers)) or set(headers) != {
            clean(x) for x in schema.values()
        }:
            raise HTTPException(422, "Названия столбцов должны совпадать с шаблоном")
        rows = []
        for row in source:
            if len(rows) >= 10000:
                raise ValueError()
            rows.append(row)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(
            422,
            "Не удалось прочитать файл. Используйте шаблон XLSX или CSV до 10 000 строк.",
        )
    result = deepcopy(state)
    # Resolve names against the saved structure and the current file together.
    # A subdivision name is unique only within its military unit.
    catalogue = {
        name: {
            (item.get("unitId"), clean(item["name"])): item["id"]
            for item in result[name]
        }
        for name in refs.values()
    }
    unit_names = {unit["id"]: unit["name"] for unit in result["units"]}
    additions = {name: [] for name in refs.values()}
    index = {u["id"]: u for u in result["users"]}
    keys = {k: u["id"] for u in index.values() for k in matches(u)}
    used = set()
    report = []
    for line, row in enumerate(rows, 2):
        if not any(s.strip() for s in row):
            continue
        entry = {"line": line, "values": row, "action": "Новая запись", "error": ""}
        report.append(entry)
        try:
            if len(row) > len(headers):
                raise ValueError("Лишние столбцы")
            values = dict(zip(headers, row))
            x = {k: values.get(clean(v), "").strip() for k, v in schema.items()}
            if any(v.startswith("=") for v in x.values()):
                raise ValueError("Замените формулы значениями")
            if schema is columns:
                unpack_contact(x)
            for key, name in refs.items():
                if not x[key] and key == "departmentId":
                    continue
                title = " ".join(x[key].split())
                if not title:
                    raise ValueError(f"Не заполнено обязательное поле «{schema[key]}»")
                if len(title) > 256:
                    raise ValueError(
                        f"Поле «{schema[key]}» не должно превышать 256 символов"
                    )
                parent = x["unitId"] if key == "subdivisionId" else None
                lookup = (parent, clean(title))
                if lookup not in catalogue[name]:
                    item = {"id": str(uuid4()), "name": title}
                    if parent:
                        item["unitId"] = parent
                    if key == "unitId":
                        unit_names[item["id"]] = title
                    result[name].append(item)
                    catalogue[name][lookup] = item["id"]
                    additions[name].append(
                        {"name": title, "unit": unit_names.get(parent)}
                    )
                x[key] = catalogue[name][lookup]
            uid = x["id"]
            found = {keys[k] for k in matches(x) if k in keys}
            if uid:
                found.add(uid)
            if len(found) > 1:
                raise ValueError("Конфликт ID, ФИО или контактов разных сотрудников")
            uid = next(iter(found), str(uuid4()))
            if uid in used:
                raise ValueError("Дубликат в файле")
            prev = index.get(uid)
            if prev and not x["id"] and next(matches(x)) != next(matches(prev)):
                raise ValueError("Номер или почта уже заняты. Проверьте ФИО и ID")
            x["id"] = uid
            person = Person.model_validate({**(prev or {}), **x}).model_dump()
            if prev:
                entry["action"] = "Обновление" if person != prev else "Без изменений"
                prev.update(person)
            else:
                result["users"].append(person)
            used.add(uid)
            for k in matches(person):
                keys[k] = uid
        except ValidationError as e:
            entry["error"] = errors(e)
        except ValueError as e:
            entry["error"] = str(e)
    if not report:
        raise HTTPException(422, "Нет строк с данными")
    return result, {"headers": headers, "rows": report, "additions": additions}
