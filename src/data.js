export const RANKS = [
  "Рядовой",
  "Ефрейтор",
  "Младший сержант",
  "Сержант",
  "Старший сержант",
  "Старшина",
  "Прапорщик",
  "Старший прапорщик",
  "Младший лейтенант",
  "Лейтенант",
  "Старший лейтенант",
  "Капитан",
  "Майор",
  "Подполковник",
  "Полковник",
  "Гражданский персонал",
];

export function uid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function fullName(user) {
  return [user.lastName, user.firstName, user.middleName]
    .filter(Boolean)
    .join(" ");
}

export function digits(value) {
  return String(value || "").replace(/\D/g, "");
}

export function formatMobile(value) {
  const raw = digits(value);
  let national = raw;
  if (national.length === 11 && (national[0] === "7" || national[0] === "8")) {
    national = national.slice(1);
  }
  if (national.length !== 10) return String(value || "").trim();
  return `+7 (${national.slice(0, 3)}) ${national.slice(3, 6)}-${national.slice(6, 8)}-${national.slice(8)}`;
}

export function emptyUserForm() {
  return {
    departmentId: "",
    cityPhone: "",
    email: "",
    room: "",
    photo: "",
    notes: "",
    lastName: "",
    firstName: "",
    middleName: "",
    rank: "",
    position: "",
    unitId: "",
    subdivisionId: "",
    internalPhone: "",
    mobilePhone: "",
  };
}

export function userToForm(user) {
  return {
    departmentId: user.departmentId || "",
    cityPhone: user.cityPhone || "",
    email: user.email || "",
    room: user.room || "",
    photo: user.photo || "",
    notes: user.notes || "",
    lastName: user.lastName || "",
    firstName: user.firstName || "",
    middleName: user.middleName || "",
    rank: user.rank || "",
    position: user.position || "",
    unitId: user.unitId || "",
    subdivisionId: user.subdivisionId || "",
    internalPhone: user.internalPhone || "",
    mobilePhone: user.mobilePhone || "",
  };
}

const NAME_RE = /^[\p{L}][\p{L}'’ -]{0,255}$/u;
export function validateUser(form) {
  const errors = {};
  if (!NAME_RE.test(form.lastName.trim())) errors.lastName = "Укажите фамилию";
  if (!NAME_RE.test(form.firstName.trim())) errors.firstName = "Укажите имя";
  if (form.middleName.trim() && !NAME_RE.test(form.middleName.trim())) {
    errors.middleName = "Проверьте отчество";
  }
  if (!form.rank) errors.rank = "Выберите звание";
  if (form.position.trim().length < 2) errors.position = "Укажите должность";
  if (!form.unitId) errors.unitId = "Выберите воинскую часть";
  if (!form.subdivisionId) errors.subdivisionId = "Выберите подразделение";

  const internal = form.internalPhone.trim();
  const mobile = form.mobilePhone.trim();
  if (
    internal &&
    (digits(internal).length < 2 ||
      digits(internal).length > 8 ||
      !/^[\d\s-]+$/.test(internal))
  ) {
    errors.internalPhone = "Внутренний номер: от 2 до 8 цифр";
  }
  if (mobile) {
    const mobileDigits = digits(mobile);
    const valid =
      (mobileDigits.length === 11 &&
        (mobileDigits[0] === "7" || mobileDigits[0] === "8")) ||
      mobileDigits.length === 10;
    if (!valid || !/^\+?[\d ()-]+$/.test(mobile))
      errors.mobilePhone = "Формат: +7 (900) 000-00-00";
  }
  const city = form.cityPhone.trim();
  if (
    city &&
    (!/^\+?[\d ()-]+$/.test(city) ||
      digits(city).length < 5 ||
      digits(city).length > 15)
  )
    errors.cityPhone = "Укажите от 5 до 15 цифр";
  if (
    form.email.trim() &&
    !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())
  )
    errors.email = "Проверьте почту";
  if (!internal && !mobile && !city && !errors.internalPhone) {
    errors.internalPhone = "Укажите хотя бы один номер";
  }
  return errors;
}

export function normalizeUser(form) {
  return {
    departmentId: form.departmentId,
    cityPhone: form.cityPhone,
    email: form.email,
    room: form.room,
    photo: form.photo,
    notes: form.notes,
    lastName: form.lastName.trim(),
    firstName: form.firstName.trim(),
    middleName: form.middleName.trim(),
    rank: form.rank,
    position: form.position.trim(),
    unitId: form.unitId,
    subdivisionId: form.subdivisionId,
    internalPhone: form.internalPhone.trim(),
    mobilePhone: form.mobilePhone.trim() ? formatMobile(form.mobilePhone) : "",
  };
}

export function phoneCount(users) {
  return users.reduce((count, user) => {
    return (
      count +
      (user.cityPhone?.trim() ? 1 : 0) +
      (user.internalPhone?.trim() ? 1 : 0) +
      (user.mobilePhone?.trim() ? 1 : 0)
    );
  }, 0);
}

export function positionCount(users) {
  return new Set(users.map((user) => user.position?.trim()).filter(Boolean))
    .size;
}

export function findUnit(units, id) {
  return units.find((unit) => unit.id === id);
}

export function findSubdivision(subdivisions, id) {
  return subdivisions.find((item) => item.id === id);
}

export function userMatches(
  user,
  query,
  units,
  subdivisions,
  departments = [],
) {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  const unitName = findUnit(units, user.unitId)?.name || "";
  const subdivisionName =
    findSubdivision(subdivisions, user.subdivisionId)?.name || "";
  const text = [
    fullName(user),
    user.cityPhone,
    user.email,
    user.room,
    user.notes,
    departments.find((d) => d.id === user.departmentId)?.name,
    user.rank,
    user.position,
    unitName,
    subdivisionName,
    user.internalPhone,
    user.mobilePhone,
  ]
    .map(value=>String(value||"").toLowerCase());
  if (text.some(value=>value.includes(normalized))) return true;
  const queryDigits = digits(normalized);
  if (queryDigits && /^[+\d ()-]+$/.test(normalized)) {
    const phone = queryDigits.replace(/^8(?=\d{10}$)/, "7");
    return [user.mobilePhone, user.internalPhone, user.cityPhone].some((n) =>
      digits(n)
        .replace(/^8(?=\d{10}$)/, "7")
        .includes(phone),
    );
  }
  return false;
}

export function compareByName(a, b) {
  return fullName(a).localeCompare(fullName(b), "ru");
}
