// Speech-only Malayalam number normalization. This module never changes UI/result data.

const SMALL = [
  "പൂജ്യം",
  "ഒന്ന്",
  "രണ്ട്",
  "മൂന്ന്",
  "നാല്",
  "അഞ്ച്",
  "ആറ്",
  "ഏഴ്",
  "എട്ട്",
  "ഒൻപത്",
  "പത്ത്",
  "പതിനൊന്ന്",
  "പന്ത്രണ്ട്",
  "പതിമൂന്ന്",
  "പതിനാല്",
  "പതിനഞ്ച്",
  "പതിനാറ്",
  "പതിനേഴ്",
  "പതിനെട്ട്",
  "പത്തൊമ്പത്",
];

const TENS = new Map([
  [20, ["ഇരുപത്", "ഇരുപത്തി"]],
  [30, ["മുപ്പത്", "മുപ്പത്തി"]],
  [40, ["നാല്പത്", "നാല്പത്തി"]],
  [50, ["അമ്പത്", "അമ്പത്തി"]],
  [60, ["അറുപത്", "അറുപത്തി"]],
  [70, ["എഴുപത്", "എഴുപത്തി"]],
  [80, ["എൺപത്", "എൺപത്തി"]],
  [90, ["തൊണ്ണൂറ്", "തൊണ്ണൂറ്റി"]],
]);

const UNIT_ENDINGS = [
  "",
  "യൊന്ന്",
  "രണ്ട്",
  "മൂന്ന്",
  "നാല്",
  "യഞ്ച്",
  "യാറ്",
  "യേഴ്",
  null,
  null,
];

const HUNDREDS = new Map([
  [1, ["നൂറ്", "നൂറ്റി"]],
  [2, ["ഇരുന്നൂറ്", "ഇരുന്നൂറ്റി"]],
  [3, ["മുന്നൂറ്", "മുന്നൂറ്റി"]],
  [4, ["നാനൂറ്", "നാനൂറ്റി"]],
  [5, ["അഞ്ഞൂറ്", "അഞ്ഞൂറ്റി"]],
  [6, ["അറുനൂറ്", "അറുനൂറ്റി"]],
  [7, ["എഴുന്നൂറ്", "എഴുന്നൂറ്റി"]],
  [8, ["എണ്ണൂറ്", "എണ്ണൂറ്റി"]],
  [9, ["തൊള്ളായിരം", "തൊള്ളായിരത്തി"]],
]);

const THOUSAND_WORDS = new Map([
  [1, ["ആയിരം", "ആയിരത്തി"]],
  [2, ["രണ്ടായിരം", "രണ്ടായിരത്തി"]],
  [3, ["മൂവായിരം", "മൂവായിരത്തി"]],
  [4, ["നാലായിരം", "നാലായിരത്തി"]],
  [5, ["അയ്യായിരം", "അയ്യായിരത്തി"]],
  [6, ["ആറായിരം", "ആറായിരത്തി"]],
  [7, ["ഏഴായിരം", "ഏഴായിരത്തി"]],
  [8, ["എട്ടായിരം", "എട്ടായിരത്തി"]],
  [9, ["ഒൻപതിനായിരം", "ഒൻപതിനായിരത്തി"]],
  [10, ["പതിനായിരം", "പതിനായിരത്തി"]],
  [11, ["പതിനൊന്നായിരം", "പതിനൊന്നായിരത്തി"]],
  [12, ["പന്ത്രണ്ടായിരം", "പന്ത്രണ്ടായിരത്തി"]],
]);

const HALF_WORDS = new Map([
  [0, "അര"],
  [1, "ഒന്നര"],
  [2, "രണ്ടര"],
  [3, "മൂന്നര"],
  [4, "നാലര"],
  [5, "അഞ്ചര"],
  [6, "ആറര"],
  [7, "ഏഴര"],
  [8, "എട്ടര"],
  [9, "ഒൻപതര"],
  [10, "പത്തര"],
  [11, "പതിനൊന്നര"],
  [12, "പന്ത്രണ്ടര"],
  [13, "പതിമൂന്നര"],
  [14, "പതിനാലര"],
  [15, "പതിനഞ്ചര"],
  [16, "പതിനാറര"],
  [17, "പതിനേഴര"],
  [18, "പതിനെട്ടര"],
  [19, "പത്തൊമ്പതര"],
  [20, "ഇരുപതര"],
]);

const MALAYALAM_DIGITS = new Map(
  [..."൦൧൨൩൪൫൬൭൮൯"].map((digit, index) => [digit, String(index)]),
);
const DIGIT_PATTERN = "[0-9൦-൯]";
const INTEGER_PATTERN = `${DIGIT_PATTERN}+(?:,${DIGIT_PATTERN}+)*`;
const TOKEN_PATTERN = new RegExp(
  `(?<![\\p{L}\\p{M}\\p{N}])(?:(?<signBefore>[-−])\\s*)?(?<currency>₹\\s*)?(?:(?<signAfter>[-−])\\s*)?(?<integer>${INTEGER_PATTERN})(?:\\.(?<fraction>${DIGIT_PATTERN}+))?(?<half>½)?(?![\\p{L}\\p{M}\\p{N}])|(?<![\\p{L}\\p{M}\\p{N}])(?<bareHalf>½)(?![\\p{L}\\p{M}\\p{N}])`,
  "gu",
);
const VALID_GROUPING = new RegExp(
  `^(?:${DIGIT_PATTERN}+|${DIGIT_PATTERN}{1,3}(?:,${DIGIT_PATTERN}{3})+|${DIGIT_PATTERN}{1,2}(?:,${DIGIT_PATTERN}{2})*,${DIGIT_PATTERN}{3})$`,
  "u",
);
const MAX_NUMBER = 999_999_999;

function toAsciiDigits(value) {
  return [...value].map((char) => MALAYALAM_DIGITS.get(char) ?? char).join("");
}

function wordsBelowHundred(value) {
  if (value < SMALL.length) return SMALL[value];
  const tens = Math.floor(value / 10) * 10;
  const remainder = value % 10;
  const [whole, linked] = TENS.get(tens);
  if (remainder === 0) return whole;
  if (remainder === 8) return `${linked.slice(0, -1)}െട്ട്`;
  if (remainder === 9) return `${linked.slice(0, -1)}ൊമ്പത്`;
  return `${linked}${UNIT_ENDINGS[remainder]}`;
}

function wordsBelowThousand(value) {
  if (value < 100) return wordsBelowHundred(value);
  const hundreds = Math.floor(value / 100);
  const remainder = value % 100;
  const [whole, linked] = HUNDREDS.get(hundreds);
  return remainder === 0
    ? whole
    : `${linked} ${wordsBelowHundred(remainder)}`;
}

function scaleWords(value, scale, hasRemainder) {
  if (scale === "thousand") {
    const known = THOUSAND_WORDS.get(value);
    if (known) return known[hasRemainder ? 1 : 0];
    const suffix = hasRemainder ? "ആയിരത്തി" : "ആയിരം";
    return `${wordsBelowHundred(value)} ${suffix}`;
  }

  if (scale === "lakh") {
    const count = value === 1 ? "ഒരു" : wordsBelowHundred(value);
    return `${count} ${hasRemainder ? "ലക്ഷത്തി" : "ലക്ഷം"}`;
  }

  const count = value === 1 ? "ഒരു" : wordsBelowHundred(value);
  return `${count} കോടി`;
}

function numberWords(value) {
  if (value === 0) return SMALL[0];
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_NUMBER)
    return null;

  let remainder = value;
  const parts = [];
  const crore = Math.floor(remainder / 10_000_000);
  if (crore) {
    remainder %= 10_000_000;
    parts.push(scaleWords(crore, "crore", remainder > 0));
  }
  const lakh = Math.floor(remainder / 100_000);
  if (lakh) {
    remainder %= 100_000;
    parts.push(scaleWords(lakh, "lakh", remainder > 0));
  }
  const thousand = Math.floor(remainder / 1_000);
  if (thousand) {
    remainder %= 1_000;
    parts.push(scaleWords(thousand, "thousand", remainder > 0));
  }
  if (remainder) parts.push(wordsBelowThousand(remainder));
  return parts.join(" ");
}

/** Say a non-negative integer in Malayalam, through at least one crore. */
export function malayalamNumber(n) {
  const value = typeof n === "bigint" ? Number(n) : n;
  if (
    (typeof n !== "bigint" && typeof n !== "number") ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > MAX_NUMBER
  ) {
    throw new RangeError("malayalamNumber expects an integer from 0 to 999,999,999");
  }
  return numberWords(value);
}

function halfWords(value) {
  if (HALF_WORDS.has(value)) return HALF_WORDS.get(value);
  const full = numberWords(value);
  if (!full) return null;
  // Match the ending, not the whole word: compound counts also need the
  // linking vowel (e.g. ഇരുപത്തിമൂന്ന് -> ഇരുപത്തിമൂന്നര).
  const endings = [
    ["ന്ന്", "ന്നര"],
    ["ണ്ട്", "ണ്ടര"],
    ["നാല്", "നാലര"],
    ["ഞ്ച്", "ഞ്ചര"],
    ["റ്", "റര"],
    ["ഴ്", "ഴര"],
    ["ട്ട്", "ട്ടര"],
    ["ത്", "തര"],
  ];
  const ending = endings.find(([suffix]) => full.endsWith(suffix));
  return ending
    ? full.slice(0, -ending[0].length) + ending[1]
    : full + " പോയിന്റ് അഞ്ച്";
}

function paiseAmountWords(wholeText, fractionText = "", half = false) {
  const wholeDigits = toAsciiDigits(wholeText).replaceAll(",", "");
  let totalPaise = BigInt(wholeDigits) * 100n;
  if (half) {
    totalPaise += 50n;
  } else if (fractionText) {
    const fraction = toAsciiDigits(fractionText);
    const firstTwo = (fraction + "00").slice(0, 2);
    totalPaise += BigInt(firstTwo);
    if (fraction.length > 2 && fraction[2] >= "5") totalPaise += 1n;
  }

  const rupees = totalPaise / 100n;
  const paise = Number(totalPaise % 100n);
  const rupeeWords =
    rupees === 0n ? "" : rupees === 1n ? "ഒരു" : numberWords(Number(rupees));
  if (rupees > BigInt(MAX_NUMBER)) return null;
  const parts = [];
  if (rupees > 0n || paise === 0) parts.push(`${rupeeWords || "പൂജ്യം"} രൂപ`);
  if (paise > 0) parts.push(`${paise === 1 ? "ഒരു" : numberWords(paise)} പൈസ`);
  return parts.join(" ");
}

function decimalWords(integerText, fractionText, half) {
  const integer = Number(toAsciiDigits(integerText).replaceAll(",", ""));
  if (!Number.isSafeInteger(integer) || integer > MAX_NUMBER) return null;
  const whole = numberWords(integer);
  if (half) return halfWords(integer);

  const fraction = toAsciiDigits(fractionText);
  if (/^5(?:0)*$/u.test(fraction)) return halfWords(integer);
  // Keep significant leading zeroes in decimals (e.g. 1.05 -> one point zero five).
  const fractionWords = fraction.startsWith("0")
    ? [...fraction].map((digit) => SMALL[Number(digit)]).join(" ")
    : numberWords(Number(fraction));
  return fractionWords ? `${whole} പോയിന്റ് ${fractionWords}` : null;
}

/** Convert numeric speech tokens to Malayalam without mutating visible results. */
export function malayalamSpeechText(text) {
  if (typeof text !== "string") return text;

  return text.replace(TOKEN_PATTERN, (raw, ...args) => {
    const groups = args.at(-1);
    if (groups.bareHalf) return "അര";

    const integerText = groups.integer;
    if (!integerText || !VALID_GROUPING.test(integerText)) return raw;
    const integerDigits = toAsciiDigits(integerText).replaceAll(",", "");
    const fractionText = groups.fraction ? toAsciiDigits(groups.fraction) : "";
    const negative = Boolean(groups.signBefore || groups.signAfter);

    if (groups.currency) {
      if (groups.fraction && groups.half) return raw;
      const words = paiseAmountWords(
        integerText,
        fractionText,
        Boolean(groups.half),
      );
      return words ? `${negative ? "മൈനസ് " : ""}${words}` : raw;
    }

    let words;
    if (groups.half && !fractionText) {
      const integer = Number(integerDigits);
      words = Number.isSafeInteger(integer) ? halfWords(integer) : null;
    } else if (fractionText) {
      words = decimalWords(integerText, fractionText, false);
    } else {
      const integer = Number(integerDigits);
      words = Number.isSafeInteger(integer) ? numberWords(integer) : null;
    }
    return words ? `${negative ? "മൈനസ് " : ""}${words}` : raw;
  });
}
