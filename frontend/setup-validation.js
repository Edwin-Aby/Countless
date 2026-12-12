import { parseMoney } from "./domain.js";

const MAX_MONEY = 10_000_000;

const isText = (value, maxLength, allowEmpty = false) =>
  typeof value === "string" &&
  value.trim().length <= maxLength &&
  (allowEmpty || value.trim().length > 0);

const isPositiveMoney = (value) => {
  const amount = parseMoney(value);
  return amount !== null && amount > 0 && amount <= MAX_MONEY;
};

/** Return setup form errors without changing the supplied draft. */
export function setupErrors(draft) {
  const errors = [];
  const anchors = draft && Array.isArray(draft.anchors) ? draft.anchors : [];

  if (anchors.length < 3 || anchors.length > 5)
    errors.push({ id: "st-add", key: "setup_count_error" });

  anchors.forEach((anchor, index) => {
    const item = anchor && typeof anchor === "object" ? anchor : {};
    const n = index + 1;
    const name = typeof item.name === "string" ? item.name.trim() : "";

    if (!isText(item.name, 48))
      errors.push({ id: `st-name-${index}`, key: "setup_name_error", vars: { n } });
    if (!isText(item.plural, 64))
      errors.push({ id: `st-plural-${index}`, key: "setup_plural_error", vars: { name } });
    if (!isPositiveMoney(item.price))
      errors.push({
        id: `st-price-${index}`,
        key: "setup_price_error",
        vars: { name: name || `Anchor ${n}` },
      });
    if (!isText(item.em, 32))
      errors.push({ id: `st-em-${index}`, key: "setup_icon_error", vars: { n } });
    if (!isText(item.ml, 64, true))
      errors.push({ id: `st-ml-${index}`, key: "setup_ml_error", vars: { name } });
  });

  if (!isPositiveMoney(draft?.budget))
    errors.push({ id: "st-budget", key: "setup_budget_error" });

  const unit = draft?.unit;
  if (
    !isText(unit, 64) ||
    !anchors.some((anchor) => anchor && typeof anchor.id === "string" && anchor.id === unit.trim())
  )
    errors.push({ id: "st-unit", key: "setup_unit_error" });

  return errors;
}
