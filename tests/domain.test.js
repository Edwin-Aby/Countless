import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyUpi,
  countText,
  makeChange,
  moneyText,
  normalizeIntent,
  parseMoney,
  parseQuestion,
  remainingAnchorCount,
  savingsWeeks,
  splitAmount,
  validateSharedSettings,
  weekKey,
  weeklyBudget,
} from "../frontend/domain.js";

const anchors = [
  {
    id: "chai",
    em: "☕",
    name: "chai",
    plural: "cups of chai",
    ml: "ചായ",
    price: 15,
  },
  {
    id: "lunch",
    em: "🍛",
    name: "lunch",
    plural: "lunches",
    ml: "ഉച്ചഭക്ഷണം",
    price: 120,
  },
  {
    id: "auto",
    em: "🛺",
    name: "auto ride",
    plural: "auto rides",
    ml: "ഓട്ടോ യാത്രകൾ",
    price: 60,
  },
];

test("parseMoney accepts rupees, Indian/western grouping, and up to paise precision", () => {
  assert.equal(parseMoney("₹ 1,23,456.78"), 123456.78);
  assert.equal(parseMoney("1,234,567.89"), 1234567.89);
  assert.equal(parseMoney("₹480"), 480);
  assert.equal(parseMoney("0.5"), 0.5);
  assert.equal(parseMoney(10000000), 10000000);
});

test("parseMoney rejects empty, negative, malformed, over-precise, and out-of-range values", () => {
  for (const bad of [
    "",
    "   ",
    "-1",
    "−₹1",
    "₹",
    "₹1,23,45",
    "12,34,567,890",
    "1,23,4567",
    "1.001",
    "₹20abc",
    "1e3",
    "10000000.01",
    Infinity,
    NaN,
    null,
  ]) {
    assert.equal(
      parseMoney(bad),
      null,
      `expected ${String(bad)} to be rejected`,
    );
  }
});

test("weeklyBudget preserves weekly paise and floors monthly budgets to whole rupees", () => {
  assert.equal(weeklyBudget("6500.01"), 6500.01);
  assert.equal(weeklyBudget("6500.01", "week"), 6500.01);
  assert.equal(weeklyBudget(6500, "month"), 1500);
  assert.equal(weeklyBudget(6501, "month"), 1500);
  assert.equal(weeklyBudget(1, "month"), 0);
  assert.equal(weeklyBudget("6500.01", "month"), 1500);
  assert.equal(weeklyBudget(0, "week"), 0);
  for (const invalid of ["", "-1", "1.001", "bad", Infinity, null])
    assert.equal(weeklyBudget(invalid, "month"), null);
});

test("moneyText formats using Indian grouping and trims unnecessary paise", () => {
  assert.equal(moneyText(1234567.5), "₹12,34,567.5");
  assert.equal(moneyText(480), "₹480");
  assert.equal(moneyText(12.34), "₹12.34");
  assert.equal(moneyText(50000000), "₹5,00,00,000");
});

test("countText formats large counts with Indian grouping and at most two decimals", () => {
  assert.equal(countText(50000), "50,000");
  assert.equal(countText(666667), "6,66,667");
  assert.equal(countText(1234.5), "1,234.5");
  assert.equal(countText(1234.567), "1,234.57");
});

test("savingsWeeks validates inputs and rounds up using integer paise", () => {
  assert.equal(savingsWeeks(3000, 200), 15);
  assert.equal(savingsWeeks(3001, 200), 16);
  assert.equal(savingsWeeks("3000.01", "200.00"), 16);
  assert.equal(savingsWeeks("0.30", "0.10"), 3);
  for (const [goal, perWeek] of [
    [0, 200],
    [3000, 0],
    [-1, 200],
    [3000, -1],
    ["bad", 200],
    [3000, "1.001"],
    [Infinity, 200],
  ]) {
    assert.equal(savingsWeeks(goal, perWeek), null);
  }
});

test("remainingAnchorCount always floors to half anchors at every size and exact paise boundaries", () => {
  assert.equal(remainingAnchorCount(1500, 120), 12.5);
  assert.equal(remainingAnchorCount(1499.99, 120), 12);
  assert.equal(remainingAnchorCount(60, 120), 0.5);
  assert.equal(remainingAnchorCount(59.99, 120), 0);
  assert.equal(remainingAnchorCount(0.3, 0.2), 1.5);
  assert.equal(remainingAnchorCount(10000, 120), 83);
  for (let paise = 1; paise < 1000000; paise += 113) {
    const count = remainingAnchorCount(paise / 100, 120);
    assert.ok(Number.isInteger(count * 2));
    assert.ok(count * 12000 <= paise);
    assert.ok((count + 0.5) * 12000 > paise);
  }
  assert.equal(remainingAnchorCount(-1, 120), null);
  assert.equal(remainingAnchorCount(1500, 0), null);
});

test("weekKey uses the local Monday and handles month/year rollover", () => {
  assert.equal(weekKey(new Date(2024, 0, 1, 23, 59)), "2024-01-01"); // Monday
  assert.equal(weekKey(new Date(2024, 0, 7, 12)), "2024-01-01"); // Sunday
  assert.equal(weekKey(new Date(2024, 0, 8, 0)), "2024-01-08"); // next Monday
  assert.equal(weekKey(new Date(2023, 0, 1, 12)), "2022-12-26"); // year rollover
  assert.equal(weekKey(new Date(Number.NaN)), null);
});

test("normalizeIntent validates each canonical intent and increments friend counts", () => {
  assert.deepEqual(
    normalizeIntent({ type: "split", amount: "₹900", friends: 2 }),
    { type: "split", amount: 900, people: 3 },
  );
  assert.deepEqual(
    normalizeIntent({ type: "split", amount: 1000, people: 3 }),
    { type: "split", amount: 1000, people: 3 },
  );
  assert.deepEqual(normalizeIntent({ type: "afford", amount: "120.50" }), {
    type: "afford",
    amount: 120.5,
  });
  assert.deepEqual(normalizeIntent({ type: "price", amount: 480 }), {
    type: "price",
    amount: 480,
  });
  assert.deepEqual(normalizeIntent({ type: "compare", a: 15, b: "120" }), {
    type: "compare",
    a: 15,
    b: 120,
  });
  assert.deepEqual(
    normalizeIntent({ type: "save", amount: 520, weeks: "12" }),
    { type: "save", amount: 520, weeks: 12 },
  );
  assert.deepEqual(normalizeIntent({ type: "save_goal", amount: "3000" }), {
    type: "save_goal",
    amount: 3000,
  });
  assert.deepEqual(
    normalizeIntent({ type: "save_time", amount: "3000", perWeek: "200" }),
    { type: "save_time", amount: 3000, perWeek: 200 },
  );
  assert.deepEqual(normalizeIntent({ type: "anything", amount: 20 }), {
    type: "unknown",
  });
});

test("normalizeIntent rejects invalid amounts, split sizes, and save periods", () => {
  const invalid = [
    { type: "price", amount: 0 },
    { type: "price", amount: -2 },
    { type: "afford", amount: "12.345" },
    { type: "compare", a: 20, b: "bad" },
    { type: "split", amount: 50, people: 1 },
    { type: "split", amount: 50, people: 101 },
    { type: "split", amount: 50, friends: 0 },
    { type: "split", amount: 50, people: 2.5 },
    { type: "save", amount: 10, weeks: 0 },
    { type: "save", amount: 10, weeks: 521 },
    { type: "save_goal", amount: 0 },
    { type: "save_time", amount: 3000, perWeek: 0 },
    { type: "save_time", amount: "1.001", perWeek: 200 },
  ];
  for (const item of invalid)
    assert.deepEqual(normalizeIntent(item), { type: "unknown" });
});

test("parseQuestion handles numeric and spelled English values, including friends exclusion", () => {
  assert.deepEqual(parseQuestion("Split ₹900 with 2 friends"), {
    type: "split",
    amount: 900,
    people: 3,
  });
  assert.deepEqual(parseQuestion("split 900 with2friends"), {
    type: "split",
    amount: 900,
    people: 3,
  });
  assert.deepEqual(parseQuestion("Split nine hundred with two friends"), {
    type: "unknown",
  }); // only one..twenty are supported
  assert.deepEqual(parseQuestion("split 90 with two friends"), {
    type: "split",
    amount: 90,
    people: 3,
  });
  assert.deepEqual(parseQuestion("Can I afford four hundred eighty?"), {
    type: "unknown",
  }); // unsupported compound words do not invent an amount
  assert.deepEqual(parseQuestion("Can I afford 480?"), {
    type: "afford",
    amount: 480,
  });
  assert.deepEqual(parseQuestion("Price is twenty"), {
    type: "price",
    amount: 20,
  });
  assert.deepEqual(parseQuestion("Compare 150 and 1050"), {
    type: "compare",
    a: 150,
    b: 1050,
  });
  assert.deepEqual(parseQuestion("Save 1000 over 10 weeks"), {
    type: "save",
    amount: 1000,
    weeks: 10,
  });
  assert.deepEqual(
    parseQuestion("how long to save ₹3000 if I save ₹200 a week"),
    { type: "save_time", amount: 3000, perWeek: 200 },
  );
  assert.deepEqual(parseQuestion("I want to save ₹3000 for shoes"), {
    type: "save_goal",
    amount: 3000,
  });
  assert.deepEqual(parseQuestion("is ₹450 more than ₹540"), {
    type: "compare",
    a: 450,
    b: 540,
  });
  assert.deepEqual(parseQuestion("which is cheaper, ₹450 or ₹520"), {
    type: "compare",
    a: 450,
    b: 520,
  });
  assert.deepEqual(parseQuestion("which costs less, ₹450 or ₹520"), {
    type: "compare",
    a: 450,
    b: 520,
  });
  assert.deepEqual(parseQuestion("which is costlier, ₹450 or ₹520"), {
    type: "compare",
    a: 450,
    b: 520,
  });
  assert.deepEqual(parseQuestion("450 or 520"), {
    type: "compare",
    a: 450,
    b: 520,
  });
  assert.deepEqual(parseQuestion("100 or 100"), {
    type: "compare",
    a: 100,
    b: 100,
  });
  assert.deepEqual(parseQuestion("1,00,000 vs 95,000"), {
    type: "compare",
    a: 100000,
    b: 95000,
  });
  assert.deepEqual(parseQuestion("which is more, 450 or 540"), {
    type: "compare",
    a: 450,
    b: 540,
  });
  assert.deepEqual(parseQuestion("which is bigger, 450 or 540"), {
    type: "compare",
    a: 450,
    b: 540,
  });
  const comparison = { type: "compare", a: 450, b: 520 };
  for (const question of [
    "₹450 is cheaper than ₹520",
    "₹450 costs less; ₹520 costs more",
    "is ₹450 less than ₹520",
    "which is less, 450 or 520",
    "which is smaller, 450 or 520",
  ]) {
    assert.deepEqual(parseQuestion(question), comparison, question);
  }
  assert.deepEqual(parseQuestion("Can I afford 450 more than 540?"), {
    type: "afford",
    amount: 450,
  });
  assert.deepEqual(parseQuestion("split 900 among three"), {
    type: "split",
    amount: 900,
    people: 3,
  });
  assert.deepEqual(parseQuestion("just words, no amount"), { type: "unknown" });
});

test("parseQuestion supports common Malayalam question and number words", () => {
  assert.deepEqual(parseQuestion("₹480 വാങ്ങാൻ കഴിയുമോ"), {
    type: "afford",
    amount: 480,
  });
  assert.deepEqual(parseQuestion("വില 20"), { type: "price", amount: 20 });
  assert.deepEqual(parseQuestion("900 മൂന്ന് പേരിൽ പങ്കിടുക"), {
    type: "split",
    amount: 900,
    people: 3,
  });
  assert.deepEqual(parseQuestion("1240 രൂപ 4 പേർക്ക് വീതിക്കൂ"), {
    type: "split",
    amount: 1240,
    people: 4,
  });
  assert.deepEqual(parseQuestion("900 രൂപ 2 കൂട്ടുകാരുമായി വീതിക്കൂ"), {
    type: "split",
    amount: 900,
    people: 3,
  });
  assert.deepEqual(parseQuestion("150 ഉം 1050 ഉം താരതമ്യം ചെയ്യുക"), {
    type: "compare",
    a: 150,
    b: 1050,
  });
  assert.deepEqual(parseQuestion("1000 പത്ത് ആഴ്ചയിൽ സേവ് ചെയ്യുക"), {
    type: "save",
    amount: 1000,
    weeks: 10,
  });
  assert.deepEqual(parseQuestion("₹3000 ചെരുപ്പിനായി സേവ് ചെയ്യണം"), {
    type: "save_goal",
    amount: 3000,
  });
  assert.deepEqual(parseQuestion("ഏതാണ് കൂടുതൽ, 450 അല്ലെങ്കിൽ 540?"), {
    type: "compare",
    a: 450,
    b: 540,
  });
  assert.deepEqual(parseQuestion("ഏതാണ് വിലകുറഞ്ഞത്, 450 അല്ലെങ്കിൽ 520?"), {
    type: "compare",
    a: 450,
    b: 520,
  });
  assert.deepEqual(
    parseQuestion("3000 രൂപ സേവ് ചെയ്യാൻ ആഴ്ചയിൽ 200 രൂപ മാറ്റിവെച്ചാൽ എത്ര ആഴ്ച?"),
    { type: "save_time", amount: 3000, perWeek: 200 },
  );
});

test("splitAmount preserves whole rupees and paise exactly, and rejects bad shares", () => {
  assert.deepEqual(splitAmount(900, 3), {
    shares: [300, 300, 300],
    base: 300,
    extra: 0,
  });
  assert.deepEqual(splitAmount(1000, 3), {
    shares: [334, 333, 333],
    base: 333,
    extra: 1,
  });
  assert.deepEqual(splitAmount("10.00", 3), {
    shares: [3.34, 3.33, 3.33],
    base: 3.33,
    extra: 1,
  });
  assert.deepEqual(splitAmount(10.01, 3), {
    shares: [3.34, 3.34, 3.33],
    base: 3.33,
    extra: 2,
  });
  assert.deepEqual(splitAmount(0.02, 3), {
    shares: [0.01, 0.01, 0],
    base: 0,
    extra: 2,
  });
  for (const [amount, people] of [
    [-1, 3],
    [1, 1],
    [10, 101],
    [10.001, 2],
    ["bad", 2],
  ]) {
    assert.equal(splitAmount(amount, people), null);
  }
});

test("makeChange uses bounded greedy denominations and only whole-rupee portion", () => {
  assert.deepEqual(makeChange(20), [{ v: 20, kind: "note", count: 1 }]);
  assert.deepEqual(makeChange(180), [
    { v: 100, kind: "note", count: 1 },
    { v: 50, kind: "note", count: 1 },
    { v: 20, kind: "note", count: 1 },
    { v: 10, kind: "note", count: 1 },
  ]);
  assert.deepEqual(makeChange(507.99), [
    { v: 500, kind: "note", count: 1 },
    { v: 5, kind: "coin", count: 1 },
    { v: 2, kind: "coin", count: 1 },
  ]);
  assert.deepEqual(makeChange(-10), []);
  assert.deepEqual(makeChange(10.009), []);
});

test("classifyUpi compares exact paise, finds inserted zero positions, and avoids near-factor false positives", () => {
  assert.deepEqual(classifyUpi("1.20", "1.2"), {
    key: "match",
    level: "ok",
    wantZeroIndices: [],
    screenZeroIndices: [],
  });
  assert.equal(classifyUpi("1.20", "1.21").key, "more");
  assert.deepEqual(classifyUpi(480, 4800), {
    key: "extra",
    level: "bad",
    wantZeroIndices: [],
    screenZeroIndices: [3],
  });
  assert.deepEqual(classifyUpi(480, 48), {
    key: "missing",
    level: "bad",
    wantZeroIndices: [2],
    screenZeroIndices: [],
  });
  assert.deepEqual(classifyUpi(150, 1050), {
    key: "extra",
    level: "bad",
    wantZeroIndices: [],
    screenZeroIndices: [1],
  });
  assert.equal(classifyUpi(4.8, 4800).key, "extra"); // exact 1000x
  assert.equal(classifyUpi("0.1", "1").key, "extra"); // sub-rupee exact factor
  assert.equal(classifyUpi(480, 4799).key, "vdiff"); // close to 10x is not an exact zero error
  assert.equal(classifyUpi(150, 10050).key, "vdiff"); // two arbitrary inserted zeros
  assert.equal(classifyUpi(10050, 150).key, "vdiff");
  assert.equal(classifyUpi(150, 15000).key, "extra"); // exact 100x is allowed
  assert.equal(classifyUpi(100, 120).key, "more");
  assert.equal(classifyUpi(100, 80).key, "less");
  assert.equal(classifyUpi(100, 160).key, "vdiff");
  assert.equal(classifyUpi(0, 0).key, "match");
  assert.equal(classifyUpi("bad", 10).key, "vdiff");
});

test("validateSharedSettings returns only bounded clean share data", () => {
  const raw = {
    anchors,
    budget: "1500",
    unit: "lunch",
    spends: [{ amount: 2 }],
    privateSetting: true,
  };
  assert.deepEqual(validateSharedSettings(raw), {
    anchors: anchors.map((anchor) => ({ ...anchor })),
    budget: 1500,
    unit: "lunch",
  });
  assert.equal("spends" in validateSharedSettings(raw), false);
  assert.equal(
    validateSharedSettings({ ...raw, anchors: anchors.slice(0, 2) }),
    null,
  );
  assert.equal(
    validateSharedSettings({
      ...raw,
      anchors: [...anchors, ...anchors.slice(0, 3)],
    }),
    null,
  );
  assert.equal(
    validateSharedSettings({
      ...raw,
      anchors: [anchors[0], { ...anchors[1], id: "chai" }, anchors[2]],
    }),
    null,
  );
  assert.equal(validateSharedSettings({ ...raw, unit: "not-an-anchor" }), null);
  assert.equal(validateSharedSettings({ ...raw, budget: 0 }), null);
  assert.equal(
    validateSharedSettings({
      ...raw,
      anchors: [anchors[0], { ...anchors[1], price: -1 }, anchors[2]],
    }),
    null,
  );
  assert.equal(
    validateSharedSettings({
      ...raw,
      anchors: [
        anchors[0],
        { ...anchors[1], name: "x".repeat(49) },
        anchors[2],
      ],
    }),
    null,
  );
  assert.equal(validateSharedSettings(null), null);
});
