import test from "node:test";
import assert from "node:assert/strict";
import { setupErrors } from "../frontend/setup-validation.js";

const makeDraft = () => ({
  anchors: [
    { id: "chai", em: "☕", name: "chai", plural: "cups of chai", ml: "ചായ", price: 15 },
    { id: "lunch", em: "🍛", name: "lunch", plural: "lunches", ml: "ഉച്ചഭക്ഷണം", price: 120 },
    { id: "auto", em: "🛺", name: "auto ride", plural: "auto rides", ml: "ഓട്ടോ യാത്രകൾ", price: 60 },
  ],
  budget: 1500,
  unit: "lunch",
});

const onlyError = (draft, expected) =>
  assert.deepEqual(setupErrors(draft), [expected]);

test("setupErrors accepts a valid setup draft without mutating it", () => {
  const draft = makeDraft();
  const before = structuredClone(draft);

  assert.deepEqual(setupErrors(draft), []);
  assert.deepEqual(draft, before);
});

test("setupErrors accepts inclusive field, money, and five-anchor limits", () => {
  const draft = makeDraft();
  draft.anchors[0].name = "n".repeat(48);
  draft.anchors[0].plural = "p".repeat(64);
  draft.anchors[0].em = "e".repeat(32);
  draft.anchors[0].ml = "m".repeat(64);
  draft.anchors[0].price = 10_000_000;
  draft.budget = 10_000_000;
  draft.anchors.push(
    { ...draft.anchors[0], id: "four" },
    { ...draft.anchors[1], id: "five" },
  );

  assert.deepEqual(setupErrors(draft), []);
});

test("setupErrors reports a field-specific name error for blank and overlong names", () => {
  for (const name of ["  ", "x".repeat(49)]) {
    const draft = makeDraft();
    draft.anchors[1].name = name;
    onlyError(draft, {
      id: "st-name-1",
      key: "setup_name_error",
      vars: { n: 2 },
    });
  }
});

test("setupErrors validates plural, icon, and optional Malayalam text limits", () => {
  const cases = [
    {
      change: (anchor) => (anchor.plural = ""),
      expected: { id: "st-plural-0", key: "setup_plural_error", vars: { name: "chai" } },
    },
    {
      change: (anchor) => (anchor.plural = "x".repeat(65)),
      expected: { id: "st-plural-0", key: "setup_plural_error", vars: { name: "chai" } },
    },
    {
      change: (anchor) => (anchor.em = " "),
      expected: { id: "st-em-0", key: "setup_icon_error", vars: { n: 1 } },
    },
    {
      change: (anchor) => (anchor.em = "x".repeat(33)),
      expected: { id: "st-em-0", key: "setup_icon_error", vars: { n: 1 } },
    },
    {
      change: (anchor) => (anchor.ml = "x".repeat(65)),
      expected: { id: "st-ml-0", key: "setup_ml_error", vars: { name: "chai" } },
    },
  ];

  for (const { change, expected } of cases) {
    const draft = makeDraft();
    change(draft.anchors[0]);
    onlyError(draft, expected);
  }
});

test("setupErrors treats zero and malformed prices as invalid", () => {
  for (const price of [0, "letters", "₹2abc"]) {
    const draft = makeDraft();
    draft.anchors[2].price = price;
    onlyError(draft, {
      id: "st-price-2",
      key: "setup_price_error",
      vars: { name: "auto ride" },
    });
  }
});

test("setupErrors rejects invalid budget and unit values", () => {
  for (const budget of [0, "letters", 10_000_000.01]) {
    const draft = makeDraft();
    draft.budget = budget;
    onlyError(draft, { id: "st-budget", key: "setup_budget_error" });
  }

  const draft = makeDraft();
  draft.unit = "not-an-anchor";
  onlyError(draft, { id: "st-unit", key: "setup_unit_error" });
});

test("setupErrors reports minimum and maximum anchor-count violations", () => {
  const tooFew = makeDraft();
  tooFew.anchors.pop();
  onlyError(tooFew, { id: "st-add", key: "setup_count_error" });

  const tooMany = makeDraft();
  tooMany.anchors.push({ ...tooMany.anchors[0], id: "four" }, { ...tooMany.anchors[1], id: "five" }, { ...tooMany.anchors[2], id: "six" });
  onlyError(tooMany, { id: "st-add", key: "setup_count_error" });
});

test("setupErrors returns all field errors and leaves the draft untouched", () => {
  const draft = makeDraft();
  draft.anchors[0].name = "";
  draft.anchors[1].price = 0;
  draft.budget = "letters";
  draft.unit = "missing";
  const before = structuredClone(draft);

  assert.deepEqual(setupErrors(draft), [
    { id: "st-name-0", key: "setup_name_error", vars: { n: 1 } },
    { id: "st-price-1", key: "setup_price_error", vars: { name: "lunch" } },
    { id: "st-budget", key: "setup_budget_error" },
    { id: "st-unit", key: "setup_unit_error" },
  ]);
  assert.deepEqual(draft, before);
});
