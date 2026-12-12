// Pure, dependency-free domain helpers for Countless.

const MAX_MONEY = 10_000_000;
const MAX_INTENT_AMOUNT = MAX_MONEY;
const UNKNOWN = Object.freeze({ type: "unknown" });

/**
 * Parse a non-negative INR amount. Grouping may be western (1,234,567) or
 * Indian (12,34,567); only zero, one, or two fractional digits are accepted.
 */
export function parseMoney(value) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  if (typeof value === "number" && !Number.isFinite(value)) return null;

  const text = String(value).trim();
  const match = text.match(
    /^₹?\s*((?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?)$/u,
  );
  if (!match) return null;

  const numeric = Number(match[1].replaceAll(",", ""));
  if (!Number.isFinite(numeric) || numeric < 0 || numeric > MAX_MONEY)
    return null;
  // Reject numeric inputs whose string representation contains finer-than-paise precision.
  const decimalPart = match[1].split(".")[1];
  if (decimalPart && decimalPart.length > 2) return null;
  return numeric;
}

/** Format INR with Indian digit grouping and no unnecessary trailing paise. */
export function moneyText(value) {
  const amount =
    typeof value === "number" && Number.isFinite(value) ? value : 0;
  return `₹${new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
    useGrouping: true,
  }).format(amount)}`;
}

/** Format numeric counts with Indian grouping and at most paise-like precision. */
export function countText(value) {
  const count = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
    useGrouping: true,
  }).format(count);
}

/** Weeks needed to reach a savings goal, computed using integer paise. */
export function savingsWeeks(goal, perWeek) {
  const goalAmount = parseMoney(goal);
  const weeklyAmount = parseMoney(perWeek);
  if (goalAmount === null || weeklyAmount === null || goalAmount <= 0 || weeklyAmount <= 0)
    return null;
  const goalPaise = Math.round(goalAmount * 100);
  const weeklyPaise = Math.round(weeklyAmount * 100);
  return Math.ceil(goalPaise / weeklyPaise);
}

/** Monthly budgets fund a week at 12/52 of the entered amount, rounded down. */
export function weeklyBudget(amount, period = "week") {
  const budget = parseMoney(amount);
  if (budget === null) return null;
  if (period !== "month") return budget;
  // Integer paise avoid floating-point errors at whole-rupee boundaries.
  return Math.floor((Math.round(budget * 100) * 12) / (52 * 100));
}

/** Remaining purchasing power: never round up, even above ten anchors. */
export function remainingAnchorCount(amount, anchorPrice) {
  const available = parseMoney(amount);
  const price = parseMoney(anchorPrice);
  if (available === null || price === null || price <= 0) return null;
  const availablePaise = Math.round(available * 100);
  const pricePaise = Math.round(price * 100);
  return Math.floor((availablePaise * 2) / pricePaise) / 2;
}

/** Return the local Monday for a date as YYYY-MM-DD. */
export function weekKey(date = new Date()) {
  const local = new Date(date);
  if (!Number.isFinite(local.getTime())) return null;
  local.setHours(0, 0, 0, 0);
  const sinceMonday = (local.getDay() + 6) % 7;
  local.setDate(local.getDate() - sinceMonday);
  const year = String(local.getFullYear()).padStart(4, "0");
  const month = String(local.getMonth() + 1).padStart(2, "0");
  const day = String(local.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function plainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function positiveMoney(value) {
  const parsed = parseMoney(value);
  return parsed !== null && parsed > 0 && parsed <= MAX_INTENT_AMOUNT
    ? parsed
    : null;
}

function wholeNumber(value, min, max) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && !/^\d+$/u.test(value.trim())) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= min && number <= max
    ? number
    : null;
}

/** Validate and normalize an AI or locally parsed intent. */
export function normalizeIntent(input) {
  if (!plainObject(input) || typeof input.type !== "string")
    return { ...UNKNOWN };
  const type = input.type.trim().toLowerCase();
  if (type === "unknown") return { ...UNKNOWN };

  if (type === "split") {
    const amount = positiveMoney(input.amount);
    let people = wholeNumber(input.people, 2, 100);
    if (people === null) {
      const friends = wholeNumber(input.friends, 1, 99);
      if (friends !== null) people = friends + 1;
    }
    return amount !== null && people !== null
      ? { type, amount, people }
      : { ...UNKNOWN };
  }

  if (type === "afford" || type === "price") {
    const amount = positiveMoney(input.amount);
    return amount !== null ? { type, amount } : { ...UNKNOWN };
  }

  if (type === "compare") {
    const a = positiveMoney(input.a);
    const b = positiveMoney(input.b);
    return a !== null && b !== null ? { type, a, b } : { ...UNKNOWN };
  }

  if (type === "save") {
    const amount = positiveMoney(input.amount);
    const weeks = wholeNumber(input.weeks, 1, 520);
    return amount !== null && weeks !== null
      ? { type, amount, weeks }
      : { ...UNKNOWN };
  }

  if (type === "save_goal") {
    const amount = positiveMoney(input.amount);
    return amount !== null ? { type, amount } : { ...UNKNOWN };
  }

  if (type === "save_time") {
    const amount = positiveMoney(input.amount);
    const perWeek = positiveMoney(input.perWeek);
    return amount !== null && perWeek !== null
      ? { type, amount, perWeek }
      : { ...UNKNOWN };
  }

  return { ...UNKNOWN };
}

const EN_NUMBER_WORDS = new Map([
  ["one", 1],
  ["two", 2],
  ["three", 3],
  ["four", 4],
  ["five", 5],
  ["six", 6],
  ["seven", 7],
  ["eight", 8],
  ["nine", 9],
  ["ten", 10],
  ["eleven", 11],
  ["twelve", 12],
  ["thirteen", 13],
  ["fourteen", 14],
  ["fifteen", 15],
  ["sixteen", 16],
  ["seventeen", 17],
  ["eighteen", 18],
  ["nineteen", 19],
  ["twenty", 20],
]);

const ML_NUMBER_WORDS = new Map([
  ["ഒന്ന്", 1],
  ["ഒരു", 1],
  ["രണ്ട്", 2],
  ["മൂന്ന്", 3],
  ["നാല്", 4],
  ["അഞ്ച്", 5],
  ["ആറ്", 6],
  ["ആറ്", 6],
  ["ഏഴ്", 7],
  ["എട്ട്", 8],
  ["ഒൻപത്", 9],
  ["ഒമ്പത്", 9],
  ["പത്ത്", 10],
  ["പതിനൊന്ന്", 11],
  ["പന്ത്രണ്ട്", 12],
  ["പതിമൂന്ന്", 13],
  ["പതിനാല്", 14],
  ["പതിനഞ്ച്", 15],
  ["പതിനാറ്", 16],
  ["പതിനേഴ്", 17],
  ["പതിനെട്ട്", 18],
  ["പത്തൊമ്പത്", 19],
  ["ഇരുപത്", 20],
]);

function questionNumbers(question) {
  const found = [];
  const add = (start, end, value, raw) => {
    if (!Number.isFinite(value)) return;
    if (found.some((item) => start < item.end && end > item.start)) return;
    found.push({ start, end, value, raw });
  };

  // Ordinary numeric tokens, retaining commas so parseMoney can reject bad grouping.
  const numericPattern =
    /(?<![\p{L}\p{N}])₹?\s*\d[\d,]*(?:\.\d+)?(?![\p{L}\p{N}])/gu;
  for (const match of question.matchAll(numericPattern)) {
    const raw = match[0].trim();
    const value = parseMoney(raw);
    if (value !== null)
      add(match.index, match.index + match[0].length, value, raw);
  }

  // The requested compact spelling "with2friends" is accepted explicitly.
  const compactFriends = /\bwith(\d{1,3})friends?\b/giu;
  for (const match of question.matchAll(compactFriends)) {
    const digitStart = match.index + match[0].indexOf(match[1]);
    add(digitStart, digitStart + match[1].length, Number(match[1]), match[1]);
  }

  const wordPattern = /(?<![\p{L}\p{M}])([\p{L}\p{M}]+)(?![\p{L}\p{M}])/gu;
  for (const match of question.matchAll(wordPattern)) {
    const word = match[1].toLowerCase();
    const value = EN_NUMBER_WORDS.get(word) ?? ML_NUMBER_WORDS.get(word);
    if (value !== undefined)
      add(match.index, match.index + match[0].length, value, word);
  }

  return found.sort((a, b) => a.start - b.start);
}

function isFriendCount(question, token) {
  const after = question.slice(token.end);
  return /^\s*(?:friends?\b|സുഹൃ|കൂട്ടുകാര)/iu.test(after);
}

function isPeopleCount(question, token) {
  const before = question.slice(0, token.start);
  const after = question.slice(token.end);
  const introduced = /(?:\b(?:among|between|into|by|in)\s*|പേർ\s*)$/iu.test(
    before,
  );
  const labeled = /^\s*(?:people\b|persons?\b|ways?\b|പേ|ആളുകൾ)/iu.test(after);
  return introduced || labeled;
}

function isWeekCount(question, token) {
  const before = question.slice(0, token.start);
  const after = question.slice(token.end);
  return (
    /^\s*(?:weeks?\b|wks?\b|ആഴ്ച(?:കൾ)?)/iu.test(after) ||
    (/(?:\b(?:in|over|for)\s*|കഴിഞ്ഞ്\s*|കൊണ്ട്\s*)$/iu.test(before) &&
      /ആഴ്ച/u.test(question))
  );
}

function isWeeklyRate(question, token) {
  const before = question.slice(0, token.start);
  const after = question.slice(token.end);
  return (
    /^\s*(?:(?:per|a|each|every)\s+week\b|weekly\b|(?:രൂപ\s*)?(?:ഓരോ\s*)?ആഴ്ച(?:യിൽ|തോറും|യും)?)/iu.test(
      after,
    ) ||
    /(?:ആഴ്ചയിൽ|ഓരോ\s+ആഴ്ച(?:യും)?)\s*₹?\s*$/iu.test(before)
  );
}

/**
 * Small offline English/Malayalam intent parser. It extracts values only;
 * calculations and friends-to-people conversion remain in ordinary code.
 */
export function parseQuestion(question) {
  if (typeof question !== "string" || question.trim() === "")
    return { ...UNKNOWN };
  const text = question.trim();
  // Do not misread unsupported compounds such as "four hundred" as merely four.
  if (
    /(?:\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\s+(?:hundred|thousand|million|billion|lakh|lakhs|crore|crores)\b|(?:ഒന്ന്|ഒരു|രണ്ട്|മൂന്ന്|നാല്|അഞ്ച്|ആറ്|ഏഴ്|എട്ട്|ഒൻപത്|ഒമ്പത്|പത്ത്|പതിനൊന്ന്|പന്ത്രണ്ട്|പതിമൂന്ന്|പതിനാല്|പതിനഞ്ച്|പതിനാറ്|പതിനേഴ്|പതിനെട്ട്|പത്തൊമ്പത്|ഇരുപത്)\s*(?:നൂറ്|ആയിരം|ലക്ഷം|കോടി))/iu.test(
      text,
    )
  )
    return { ...UNKNOWN };
  const tokens = questionNumbers(text);
  const has = (pattern) => pattern.test(text);

  const compareQuestion = has(
    /\b(?:compare|comparison|versus|vs\.?|difference|more\s+than|less\s+than|costs?\s+less|cheaper|costlier|more\s+expensive|less\s+expensive|which\s+(?:one\s+)?(?:(?:is|costs?)\s+)?(?:more|less|bigger|smaller|larger|greater|cheaper|costlier|expensive))\b|താരതമ്യം|തമ്മിൽ|വ്യത്യാസം|ഏതാണ്\s*(?:കൂടുതൽ|വലുത്|കുറവ്|വിലകുറഞ്ഞത്|ചെലവേറിയത്)|ഏത്\s*(?:കൂടുതൽ|വലുത്|കുറവ്|വിലകുറഞ്ഞത്|ചെലവേറിയത്)/iu,
  );
  const bareAmountPair =
    tokens.length === 2 &&
    has(/\b(?:or|versus|vs\.?)\b|അല്ലെങ്കിൽ|അതോ/iu);
  const competingAction = has(
    /\b(?:afford|can\s+i\s+buy|can\s+we\s+buy|split|divide|share|save|saving|set\s+aside|put\s+away)\b|വിഭജിക്കുക|പങ്കിടുക|വീതിക്കുക|വാങ്ങാൻ|വാങ്ങാനാകുമോ|താങ്ങാനാകുമോ|സേവ്|സംഭരിക്കുക|സമ്പാദിക്കുക|കൂട്ടിവെക്കുക|സൂക്ഷിക്കുക/iu,
  );
  if ((compareQuestion || bareAmountPair) && !competingAction) {
    if (tokens.length < 2) return { ...UNKNOWN };
    return normalizeIntent({
      type: "compare",
      a: tokens[0].value,
      b: tokens[1].value,
    });
  }

  if (
    has(
      /\b(?:save|saving|set aside|put away)\b|സേവ്|സംഭരിക്കുക|സമ്പാദിക്കുക|കൂട്ടിവെക്കുക|സൂക്ഷിക്കുക/iu,
    )
  ) {
    const weeklyRateToken = tokens.find((token) => isWeeklyRate(text, token));
    const asksDuration = has(
      /\bhow\s+long\b|\bhow\s+many\s+weeks\b|എത്ര\s*(?:ആഴ്ച|നാൾ|ദിവസം)|എത്രകാലം/iu,
    );
    if (asksDuration && weeklyRateToken) {
      const amountToken = tokens.find((token) => token !== weeklyRateToken);
      if (amountToken)
        return normalizeIntent({
          type: "save_time",
          amount: amountToken.value,
          perWeek: weeklyRateToken.value,
        });
      return { ...UNKNOWN };
    }

    const weeksToken = tokens.find((token) => isWeekCount(text, token));
    const amountToken = tokens.find((token) => token !== weeksToken);
    if (amountToken && weeksToken)
      return normalizeIntent({
        type: "save",
        amount: amountToken.value,
        weeks: weeksToken.value,
      });

    const asksForGoal = has(
      /\b(?:want\s+to\s+save|would\s+like\s+to\s+save)\b|\bsave\b.*\bfor\b|(?:സേവ്|സംഭരിക്കുക|സമ്പാദിക്കുക|കൂട്ടിവെക്കുക|സൂക്ഷിക്കുക)\s*(?:ചെയ്യണം|ചെയ്യാൻ|ആഗ്രഹിക്കുന്നു|വേണ്ടി)/iu,
    );
    if (amountToken && asksForGoal)
      return normalizeIntent({ type: "save_goal", amount: amountToken.value });
    return { ...UNKNOWN };
  }

  if (
    has(
      /\b(?:split|divide|share)\b|വിഭജിക്കുക|പങ്കിടുക|പങ്കിടാം|വീതിക്കുക|വീതിക്കൂ|വീതിക്കണം/iu,
    )
  ) {
    const friendToken = tokens.find((token) => isFriendCount(text, token));
    const peopleToken = tokens.find(
      (token) => token !== friendToken && isPeopleCount(text, token),
    );
    const countToken = friendToken ?? peopleToken;
    const amountToken = tokens.find(
      (token) => token !== friendToken && token !== peopleToken,
    );
    if (!amountToken || !countToken) return { ...UNKNOWN };
    const intent = friendToken
      ? { type: "split", amount: amountToken.value, friends: friendToken.value }
      : { type: "split", amount: amountToken.value, people: peopleToken.value };
    return normalizeIntent(intent);
  }

  if (
    has(
      /\b(?:afford|can\s+i\s+buy|can\s+we\s+buy)\b|വാങ്ങാൻ|വാങ്ങാനാകുമോ|താങ്ങാനാകുമോ|കഴിയുമോ/iu,
    )
  ) {
    return tokens.length
      ? normalizeIntent({ type: "afford", amount: tokens[0].value })
      : { ...UNKNOWN };
  }

  if (
    tokens.length &&
    (has(/\b(?:price|cost|how\s+much|amount)\b|വില|എത്ര|ചെലവ്/iu) ||
      tokens.length)
  ) {
    return normalizeIntent({ type: "price", amount: tokens[0].value });
  }
  return { ...UNKNOWN };
}

/**
 * Split money exactly at paise precision. For whole-rupee totals, extra is the
 * number of people receiving one additional rupee; with paise it counts people
 * receiving one additional paise. Earlier shares receive the remainder first.
 */
export function splitAmount(amount, people) {
  const total = parseMoney(amount);
  const count = wholeNumber(people, 2, 100);
  if (total === null || count === null) return null;
  const explicitDecimal =
    typeof amount === "string" && /\.\d{1,2}\s*$/u.test(amount.trim());
  if (Number.isInteger(total) && !explicitDecimal) {
    const base = Math.floor(total / count);
    const extra = total % count;
    const shares = Array.from(
      { length: count },
      (_, index) => base + (index < extra ? 1 : 0),
    );
    return { shares, base, extra };
  }
  const totalPaise = Math.round(total * 100);
  const basePaise = Math.floor(totalPaise / count);
  const extra = totalPaise % count;
  const shares = Array.from(
    { length: count },
    (_, index) => (basePaise + (index < extra ? 1 : 0)) / 100,
  );
  return { shares, base: basePaise / 100, extra };
}

/** Greedy minimum-count breakdown of the whole-rupee part of a valid amount. */
export function makeChange(amount) {
  const parsed = parseMoney(amount);
  if (parsed === null) return [];
  let remainder = Math.floor(parsed);
  const result = [];
  const denominations = [500, 200, 100, 50, 20, 10, 5, 2, 1];
  for (const v of denominations) {
    const count = Math.floor(remainder / v);
    if (count > 0) {
      result.push({ v, kind: v >= 10 ? "note" : "coin", count });
      remainder -= v * count;
    }
  }
  return result;
}

function paiseString(paise) {
  const whole = Math.floor(paise / 100);
  const fraction = paise % 100;
  return fraction === 0
    ? String(whole)
    : `${whole}.${String(fraction).padStart(2, "0").replace(/0+$/u, "")}`;
}

// If one canonical digit sequence is the other plus zeroes, return the actual
// inserted-zero indices in the longer sequence. Indices address digit strings
// with punctuation/currency omitted, not positions in the original input text.
function insertedZeroIndices(shorter, longer) {
  if (shorter.length >= longer.length) return null;
  let shortIndex = 0;
  const inserted = [];
  for (let index = 0; index < longer.length; index += 1) {
    if (shortIndex < shorter.length && longer[index] === shorter[shortIndex]) {
      shortIndex += 1;
    } else if (longer[index] === "0") {
      inserted.push(index);
    } else {
      return null;
    }
  }
  return shortIndex === shorter.length && inserted.length > 0 ? inserted : null;
}

function classify(key, level, wantZeroIndices = [], screenZeroIndices = []) {
  return { key, level, wantZeroIndices, screenZeroIndices };
}

/** Compare intended and displayed payment amounts, using exact paise arithmetic. */
export function classifyUpi(want, screen) {
  const wanted = parseMoney(want);
  const shown = parseMoney(screen);
  if (wanted === null || shown === null) return classify("vdiff", "bad");
  const wantPaise = Math.round(wanted * 100);
  const screenPaise = Math.round(shown * 100);
  if (wantPaise === screenPaise) return classify("match", "ok");

  const wantDigits = paiseString(wantPaise)
    .replace(".", "")
    .replace(/^0+(?=\d)/u, "");
  const screenDigits = paiseString(screenPaise)
    .replace(".", "")
    .replace(/^0+(?=\d)/u, "");
  const screenInserted = insertedZeroIndices(wantDigits, screenDigits);
  if (screenInserted?.length === 1)
    return classify("extra", "bad", [], screenInserted);
  const wantInserted = insertedZeroIndices(screenDigits, wantDigits);
  if (wantInserted?.length === 1)
    return classify("missing", "bad", wantInserted, []);

  // A decimal point may move while the significant digit sequence stays the same.
  // Treat only exact factors (never near-matches) as a zero-scale error.
  for (const factor of [10, 100, 1000]) {
    if (wantPaise > 0 && screenPaise === wantPaise * factor)
      return classify("extra", "bad", [], screenInserted || []);
    if (screenPaise > 0 && wantPaise === screenPaise * factor)
      return classify("missing", "bad", wantInserted || [], []);
  }

  const ratio = wantPaise === 0 ? Infinity : screenPaise / wantPaise;
  if (ratio > 1.5 || ratio < 0.67) return classify("vdiff", "bad");
  return screenPaise > wantPaise
    ? classify("more", "warn")
    : classify("less", "warn");
}

function boundedText(value, maxLength, allowEmpty = false) {
  if (typeof value !== "string") return null;
  const clean = value.trim();
  if ((!allowEmpty && clean.length === 0) || clean.length > maxLength)
    return null;
  return clean;
}

/** Validate shared caregiver settings and return only the explicitly shareable fields. */
export function validateSharedSettings(raw) {
  if (
    !plainObject(raw) ||
    !Array.isArray(raw.anchors) ||
    raw.anchors.length < 3 ||
    raw.anchors.length > 5
  )
    return null;
  const ids = new Set();
  const anchors = [];

  for (const item of raw.anchors) {
    if (!plainObject(item)) return null;
    const id = boundedText(item.id, 64);
    const em = boundedText(item.em, 32);
    const name = boundedText(item.name, 48);
    const plural = boundedText(item.plural, 64);
    const ml = boundedText(item.ml, 64, true);
    const price = positiveMoney(item.price);
    if (
      !id ||
      !/^[\p{L}\p{N}_-]+$/u.test(id) ||
      ids.has(id) ||
      !em ||
      !name ||
      !plural ||
      ml === null ||
      price === null
    )
      return null;
    ids.add(id);
    anchors.push({ id, em, name, plural, ml, price });
  }

  const budget = positiveMoney(raw.budget);
  const unit = boundedText(raw.unit, 64);
  if (budget === null || !unit || !ids.has(unit)) return null;
  return { anchors, budget, unit };
}
