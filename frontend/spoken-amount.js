import { parseMoney } from "./domain.js";

const EN_SMALL = new Map(Object.entries({
  zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19,
}).map(([word, value]) => [word, value]));
const EN_TENS = new Map([
  ["twenty", 20], ["thirty", 30], ["forty", 40], ["fifty", 50],
  ["sixty", 60], ["seventy", 70], ["eighty", 80], ["ninety", 90],
]);
const EN_SCALES = new Map([
  ["hundred", 100], ["thousand", 1_000], ["lakh", 100_000],
  ["lac", 100_000], ["crore", 10_000_000],
]);
const EN_FILLER = new Set(["and", "rupee", "rupees", "rs", "inr", "only", "please"]);

const ML_UNITS = new Map([
  ["പൂജ്യം", 0], ["ഒന്ന്", 1], ["ഒരു", 1], ["ഒര", 1], ["രണ്ട്", 2],
  ["മൂന്ന്", 3], ["നാല്", 4], ["അഞ്ച്", 5], ["ആറ്", 6], ["ആറു", 6],
  ["ഏഴ്", 7], ["എട്ട്", 8], ["ഒൻപത്", 9], ["ഒമ്പത്", 9],
  ["പത്ത്", 10], ["പതിനൊന്ന്", 11], ["പന്ത്രണ്ട്", 12],
  ["പതിമൂന്ന്", 13], ["പതിനാല്", 14], ["പതിനഞ്ച്", 15],
  ["പതിനാറ്", 16], ["പതിനേഴ്", 17], ["പതിനെട്ട്", 18],
  ["പത്തൊമ്പത്", 19], ["ഇരുപത്", 20], ["മുപ്പത്", 30],
  ["നാല്പത്", 40], ["നാൽപത്", 40], ["നാല്പത്തി", 40],
  ["നാൽപത്തി", 40], ["അമ്പത്", 50], ["അമ്പത്തി", 50],
  ["അറുപത്", 60], ["അറുപത്തി", 60], ["എഴുപത്", 70],
  ["എഴുപത്തി", 70], ["എൺപത്", 80], ["എൺപത്തി", 80], ["യമ്പത്", 50],
  ["തൊണ്ണൂറ്", 90], ["തൊണ്ണൂറ്റി", 90], ["ഒന്നര", 1.5],
  ["രണ്ടര", 2.5], ["മൂന്നര", 3.5], ["നാലര", 4.5],
]);
const ML_HUNDREDS = new Map([
  ["നൂറ്", 100], ["നൂറ്റി", 100], ["ഇരുന്നൂറ്", 200],
  ["ഇരുന്നൂറ്റി", 200], ["മുന്നൂറ്", 300], ["മുന്നൂറ്റി", 300],
  ["നാനൂറ്", 400], ["നാനൂറ്റി", 400], ["അഞ്ഞൂറ്", 500],
  ["അഞ്ഞൂറ്റി", 500], ["അറുനൂറ്", 600], ["അറുനൂറ്റി", 600],
  ["എഴുന്നൂറ്", 700], ["എഴുന്നൂറ്റി", 700], ["എണ്ണൂറ്", 800],
  ["എണ്ണൂറ്റി", 800], ["തൊള്ളായിരം", 900], ["തൊള്ളായിരത്തി", 900],
]);
const ML_LINKED_HUNDREDS = [
  ["തൊള്ളായിരത്തി", 900], ["ഇരുന്നൂറ്റി", 200], ["മുന്നൂറ്റി", 300],
  ["നാനൂറ്റി", 400], ["അഞ്ഞൂറ്റി", 500], ["അറുനൂറ്റി", 600],
  ["എഴുന്നൂറ്റി", 700], ["എണ്ണൂറ്റി", 800], ["നൂറ്റി", 100],
];
const ML_TENS_LINKS = [
  ["തൊണ്ണൂറ്റി", 90], ["ഇരുപത്തി", 20], ["മുപ്പത്തി", 30],
  ["നാല്പത്തി", 40], ["നാൽപത്തി", 40], ["അമ്പത്തി", 50],
  ["അറുപത്തി", 60], ["എഴുപത്തി", 70], ["എൺപത്തി", 80],
];
const ML_SCALES = new Map([
  ["ആയിരം", 1_000], ["ആയിരത്തി", 1_000], ["ലക്ഷം", 100_000],
  ["ലക്ഷത്തി", 100_000], ["കോടി", 10_000_000], ["കോടി", 10_000_000],
]);
const ML_COMPACT_THOUSANDS = new Map([
  ["ആയിരം", 1_000], ["ഒരായിരം", 1_000], ["ഒന്നായിരം", 1_000],
  ["രണ്ടായിരം", 2_000], ["രണ്ടായിരത്തി", 2_000],
  ["മൂവായിരം", 3_000], ["മൂവായിരത്തി", 3_000],
  ["നാലായിരം", 4_000], ["നാലായിരത്തി", 4_000],
  ["അയ്യായിരം", 5_000], ["അയ്യായിരത്തി", 5_000],
  ["ആറായിരം", 6_000], ["ആറായിരത്തി", 6_000],
  ["ഏഴായിരം", 7_000], ["ഏഴായിരത്തി", 7_000],
  ["എട്ടായിരം", 8_000], ["എട്ടായിരത്തി", 8_000],
  ["ഒൻപതിനായിരം", 9_000], ["പതിനായിരം", 10_000],
  ["പതിനൊന്നായിരം", 11_000], ["പന്ത്രണ്ടായിരം", 12_000],
]);
const ML_FILLER = /(?:രൂപകൾ?|രൂപാ|രൂപം|രൂപ|മാത്രം|ഇന്ത്യൻ രൂപ)/gu;
const MALAYALAM_DIGITS = new Map([..."൦൧൨൩൪൫൬൭൮൯"].map((digit, index) => [digit, String(index)]));
const MAX_SPOKEN_MONEY = 10_000_000;

function asciiDigits(text) {
  return [...text].map((char) => MALAYALAM_DIGITS.get(char) ?? char).join("");
}

function checkedMoney(value) {
  if (!Number.isFinite(value) || value < 0 || value > MAX_SPOKEN_MONEY) return null;
  const rounded = Math.round(value * 100) / 100;
  return parseMoney(String(rounded));
}

function validNumberGrouping(value) {
  if (!value.includes(",")) return /^\d+(?:\.\d+)?$/u.test(value);
  const [whole, fraction = ""] = value.split(".");
  return (
    /^(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})$/u.test(whole) &&
    (!fraction || /^\d+$/u.test(fraction))
  );
}

function parseNumericScale(text) {
  const match = text.match(/(?<![\p{L}\p{M}\p{N}])(?<number>\d[\d,]*(?:\.\d+)?)\s*(?<scale>crores?|cr|lakhs?|lacs?|thousands?)(?![\p{L}\p{M}\p{N}])/iu);
  if (!match || !validNumberGrouping(match.groups.number)) return null;
  const number = Number(match.groups.number.replaceAll(",", ""));
  const scale = match.groups.scale.toLowerCase();
  const multiplier = /^(?:crore|crores|cr)$/u.test(scale)
    ? 10_000_000
    : /^(?:lakh|lakhs|lac|lacs)$/u.test(scale)
      ? 100_000
      : 1_000;
  return checkedMoney(number * multiplier);
}

function englishTokens(text) {
  return (text.toLowerCase().match(/[a-z]+|\d[\d,]*(?:\.\d+)?/gu) || [])
    .filter((token) => !EN_FILLER.has(token));
}

function englishInteger(tokens) {
  if (!tokens.length) return null;
  const values = tokens.map((token) => {
    if (EN_SMALL.has(token)) return EN_SMALL.get(token);
    if (EN_TENS.has(token)) return EN_TENS.get(token);
    if (EN_SCALES.has(token)) return token;
    if (/^\d[\d,]*(?:\.\d+)?$/u.test(token) && validNumberGrouping(token))
      return Number(token.replaceAll(",", ""));
    return null;
  });
  if (values.some((value) => value === null)) return null;

  // Shop speech often omits "hundred": four eighty means four hundred eighty.
  if (tokens.length === 2 && values[0] >= 1 && values[0] <= 9 && values[1] >= 10 && values[1] < 100)
    return values[0] * 100 + values[1];

  let total = 0;
  let current = 0;
  for (const token of tokens) {
    const value = EN_SMALL.has(token) ? EN_SMALL.get(token) : EN_TENS.get(token);
    if (value !== undefined) {
      current += value;
      continue;
    }
    const numeric = /^\d/u.test(token) ? Number(token.replaceAll(",", "")) : null;
    if (numeric !== null) {
      current += numeric;
      continue;
    }
    if (token === "hundred") {
      current = (current || 1) * 100;
      continue;
    }
    const scale = EN_SCALES.get(token);
    if (scale) {
      total += (current || 1) * scale;
      current = 0;
      continue;
    }
    return null;
  }
  return total + current;
}

function parseEnglishWords(text) {
  let tokens = englishTokens(text);
  if (!tokens.length) return null;
  let scaleMultiplier = 1;
  const last = tokens.at(-1);
  if (["lakh", "lac", "thousand", "crore"].includes(last)) {
    scaleMultiplier = EN_SCALES.get(last);
    tokens = tokens.slice(0, -1);
  }

  const point = tokens.indexOf("point");
  if (point >= 0) {
    const whole = englishInteger(tokens.slice(0, point));
    const decimalTokens = tokens.slice(point + 1);
    if (whole === null || !decimalTokens.length) return null;
    const decimalDigits = decimalTokens.map((token) => {
      if (/^\d+$/u.test(token)) return token;
      if (EN_SMALL.has(token) && EN_SMALL.get(token) <= 9) return String(EN_SMALL.get(token));
      return null;
    });
    if (decimalDigits.some((digit) => digit === null)) return null;
    return checkedMoney((whole + Number(`0.${decimalDigits.join("")}`)) * scaleMultiplier);
  }
  const value = englishInteger(tokens);
  return value === null ? null : checkedMoney(value * scaleMultiplier);
}

function malayalamWordValue(word) {
  if (ML_UNITS.has(word)) return ML_UNITS.get(word);
  if (ML_HUNDREDS.has(word)) return ML_HUNDREDS.get(word);
  for (const [prefix, value] of ML_LINKED_HUNDREDS) {
    if (word.startsWith(prefix)) {
      const rest = word.slice(prefix.length);
      const tail = rest ? malayalamWordValue(rest) : 0;
      if (tail !== null && tail < 100) return value + tail;
    }
  }
  for (const [prefix, value] of ML_TENS_LINKS) {
    if (word.startsWith(prefix)) {
      const rest = word.slice(prefix.length);
      const tail = rest ? malayalamWordValue(rest) : 0;
      if (tail !== null && tail < 10) return value + tail;
    }
  }
  return null;
}

function parseMalayalamWords(text) {
  const cleaned = text.replace(ML_FILLER, " ").replace(/[\u200c\u200d]/gu, " ");
  const tokens = cleaned.match(/[\p{L}\p{M}]+/gu) || [];
  if (!tokens.length) return null;
  let total = 0;
  let group = 0;
  for (const token of tokens) {
    if (ML_COMPACT_THOUSANDS.has(token)) {
      total += ML_COMPACT_THOUSANDS.get(token);
      continue;
    }
    if (ML_SCALES.has(token)) {
      total += (group || 1) * ML_SCALES.get(token);
      group = 0;
      continue;
    }
    const scaleSuffix = ["ആയിരത്തി", "ആയിരം", "ലക്ഷത്തി", "ലക്ഷം", "കോടി"].find((suffix) => token.endsWith(suffix) && token !== suffix);
    if (scaleSuffix) {
      const prefix = token.slice(0, -scaleSuffix.length);
      const multiplier = malayalamWordValue(prefix);
      const scale = scaleSuffix.startsWith("ആയിര") ? 1_000 : scaleSuffix.startsWith("ലക്ഷ") ? 100_000 : 10_000_000;
      if (multiplier === null) return null;
      total += multiplier * scale;
      continue;
    }
    const value = malayalamWordValue(token);
    if (value === null) return null;
    group += value;
  }
  return checkedMoney(total + group);
}

/** Parse one spoken Indian-rupee amount; return null rather than guessing. */
export function parseSpokenAmount(transcript) {
  if (typeof transcript !== "string" || transcript.trim() === "") return null;
  const text = asciiDigits(transcript.normalize("NFC").toLowerCase())
    .replace(/[₹,]/gu, (match) => match === "," ? "," : " ")
    .replace(/[\u200c\u200d\uFEFF]/gu, " ")
    .replace(/[!?;:()[\]{}]/gu, " ")
    .replace(/(?<!\d)\.(?!\d)/gu, " ")
    .replace(/\b(?:rupees?|rs\.?|inr|only|please)\b/giu, " ")
    .replace(ML_FILLER, " ")
    .replace(/\s+/gu, " ")
    .trim();
  if (!text) return null;

  const scaledDigits = parseNumericScale(text);
  if (scaledDigits !== null) return scaledDigits;

  const numericTokens = text.match(/(?<![\p{L}\p{M}\d])\d[\d,]*(?:\.\d+)?(?![\p{L}\p{M}\d])/gu) || [];
  const numericOnly = numericTokens.length === 1 &&
    text.replace(numericTokens[0], " ").trim() === "";
  if (numericOnly && validNumberGrouping(numericTokens[0])) {
    const exact = parseMoney(numericTokens[0]);
    if (exact !== null) return exact;
  }
  if (numericTokens.length === 2 && numericTokens.every(validNumberGrouping)) {
    const first = Number(numericTokens[0].replaceAll(",", ""));
    const second = Number(numericTokens[1].replaceAll(",", ""));
    if (first >= 1 && first <= 9 && second >= 10 && second < 100)
      return checkedMoney(first * 100 + second);
  }

  const english = parseEnglishWords(text);
  if (english !== null) return english;
  if (/[\u0D00-\u0D7F]/u.test(text)) return parseMalayalamWords(text);
  return null;
}
