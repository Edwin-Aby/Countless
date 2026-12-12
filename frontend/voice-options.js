const QUALITY_RANK = [
  /(?:natural|neural)/iu,
  /(?:enhanced|premium)/iu,
  /google/iu,
];
const MAX_NUMBER = 999_999_999;
const SMALL_NUMBER_WORDS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const TENS_WORDS = [
  "",
  "",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
];
const DIGIT_WORDS = SMALL_NUMBER_WORDS.slice(0, 10);
const NUMBER_TOKEN =
  /(?<![\p{L}\p{M}\p{N},])(?<number>\d+(?:,\d+)*)(?:\.(?<fraction>\d+))?(?<half>½)?(?![\p{L}\p{M}\p{N},])/gu;
const RUPEE_AMOUNT =
  /₹\s*(?<number>\d+(?:,\d+)*)(?:\.(?<fraction>\d+))?(?![\p{L}\p{M}\p{N},])/gu;

function normalizedLanguage(value) {
  return typeof value === "string"
    ? value.trim().replaceAll("_", "-").toLowerCase()
    : "";
}

function languageFamily(value) {
  const language = normalizedLanguage(value);
  if (language === "english" || language === "en" || language.startsWith("en-"))
    return "en";
  if (
    language === "malayalam" ||
    language === "ml" ||
    language.startsWith("ml-")
  )
    return "ml";
  return "";
}

function voiceName(voice) {
  return typeof voice?.name === "string" ? voice.name.trim() : "";
}

/** Stable storage key for a browser voice, including its normalized locale. */
export function voiceKey(voice) {
  const uri = typeof voice?.voiceURI === "string" ? voice.voiceURI.trim() : "";
  const name = voiceName(voice);
  const kind = uri ? "uri" : "name";
  const identity = uri || name;
  return `voice-v1:${kind}:${encodeURIComponent(identity)}:${encodeURIComponent(
    normalizedLanguage(voice?.lang),
  )}`;
}

function voiceQuality(voice) {
  const name = voiceName(voice);
  const index = QUALITY_RANK.findIndex((pattern) => pattern.test(name));
  return index < 0 ? QUALITY_RANK.length : index;
}

function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Return best matching en/ml voices first, with duplicate persisted keys removed. */
export function rankVoices(voices, language) {
  const family = languageFamily(language);
  if (!family || !Array.isArray(voices)) return [];

  const candidates = voices
    .filter((voice) => languageFamily(voice?.lang) === family)
    .map((voice) => {
      const lang = normalizedLanguage(voice?.lang);
      return {
        voice,
        key: voiceKey(voice),
        localeRank: lang === `${family}-in` ? 0 : 1,
        qualityRank: voiceQuality(voice),
        lang,
        name: voiceName(voice).toLowerCase(),
        uri: typeof voice?.voiceURI === "string" ? voice.voiceURI.trim() : "",
      };
    })
    .sort(
      (a, b) =>
        a.localeRank - b.localeRank ||
        a.qualityRank - b.qualityRank ||
        compareText(a.name, b.name) ||
        compareText(a.lang, b.lang) ||
        compareText(a.uri, b.uri),
    );

  const seen = new Set();
  const ranked = [];
  for (const candidate of candidates) {
    if (seen.has(candidate.key)) continue;
    seen.add(candidate.key);
    ranked.push(candidate.voice);
  }
  return ranked;
}

/** Select an available saved voice, or the best matching voice, if any. */
export function selectVoice(voices, language, savedKey = "") {
  const ranked = rankVoices(voices, language);
  if (savedKey) {
    const saved = ranked.find((voice) => voiceKey(voice) === savedKey);
    if (saved) return saved;
  }
  return ranked[0] ?? null;
}

function wordsBelowHundred(value) {
  if (value < 20) return SMALL_NUMBER_WORDS[value];
  const tens = TENS_WORDS[Math.floor(value / 10)];
  const remainder = value % 10;
  return remainder ? `${tens}-${SMALL_NUMBER_WORDS[remainder]}` : tens;
}

function wordsBelowThousand(value) {
  if (value < 100) return wordsBelowHundred(value);
  const hundreds = Math.floor(value / 100);
  const remainder = value % 100;
  const words = `${SMALL_NUMBER_WORDS[hundreds]} hundred`;
  return remainder ? `${words} and ${wordsBelowHundred(remainder)}` : words;
}

function numberWords(value) {
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_NUMBER) return null;
  if (value < 1000) return wordsBelowThousand(value);

  const chunks = [];
  let remainder = value;
  for (const [scale, label] of [
    [10_000_000, "crore"],
    [100_000, "lakh"],
    [1000, "thousand"],
  ]) {
    const count = Math.floor(remainder / scale);
    if (count) {
      chunks.push(`${wordsBelowThousand(count)} ${label}`);
      remainder %= scale;
    }
  }
  if (remainder) {
    const last = wordsBelowThousand(remainder);
    chunks.push(chunks.length && remainder < 100 ? `and ${last}` : last);
  }
  return chunks.join(" ");
}

function validGrouping(value) {
  if (!value.includes(",")) return /^\d+$/u.test(value);
  return (
    /^\d{1,3}(?:,\d{3})+$/u.test(value) ||
    /^\d{1,2}(?:,\d{2})*,\d{3}$/u.test(value)
  );
}

function digitSequenceWords(value) {
  return [...value].map((digit) => DIGIT_WORDS[Number(digit)]).join(" ");
}

function amountWords(integerText, fractionText = "") {
  if (!validGrouping(integerText)) return null;
  const integer = Number(integerText.replaceAll(",", ""));
  if (!Number.isSafeInteger(integer) || integer > MAX_NUMBER) return null;

  let paise = 0;
  if (fractionText) {
    const normalized = (fractionText + "00").slice(0, 2);
    paise = Number(normalized);
    if (fractionText.length > 2 && fractionText[2] >= "5") paise += 1;
  }
  const carry = paise === 100 ? 1 : 0;
  paise %= 100;
  const rupees = integer + carry;
  const rupeeWords = numberWords(rupees);
  if (!rupeeWords) return null;

  const parts = [];
  if (rupees > 0 || paise === 0) {
    parts.push(`${rupeeWords} ${rupees === 1 ? "rupee" : "rupees"}`);
  }
  if (paise > 0) {
    const paiseWords = numberWords(paise);
    parts.push(`${paiseWords} ${paise === 1 ? "paisa" : "paise"}`);
  }
  return parts.join(" and ");
}

function plainNumberWords(integerText, fractionText = "", half = false) {
  if (!validGrouping(integerText)) return null;
  const integer = Number(integerText.replaceAll(",", ""));
  const wholeWords = numberWords(integer);
  if (!wholeWords) return null;
  if (half || (fractionText && /^5(?:0)*$/u.test(fractionText))) {
    return integer === 0 ? "a half" : `${wholeWords} and a half`;
  }
  if (fractionText) return `${wholeWords} point ${digitSequenceWords(fractionText)}`;
  return wholeWords;
}

/** Convert numeric prose and rupee amounts into natural English speech text. */
export function englishSpeechText(text) {
  if (typeof text !== "string") return text;

  const withCurrency = text.replace(RUPEE_AMOUNT, (raw, ...args) => {
    const groups = args.at(-1);
    const words = amountWords(groups.number, groups.fraction || "");
    return words ?? raw;
  });

  return withCurrency.replace(NUMBER_TOKEN, (raw, ...args) => {
    const groups = args.at(-1);
    return plainNumberWords(
      groups.number,
      groups.fraction || "",
      Boolean(groups.half),
    ) ?? raw;
  });
}

/** Split text into trimmed sentence phrases while retaining sentence punctuation. */
export function sentencePhrases(text) {
  if (typeof text !== "string") return [];
  const phrases = [];
  let start = 0;
  const punctuation = /[.!?।॥]+/gu;
  for (const match of text.matchAll(punctuation)) {
    const index = match.index;
    const end = index + match[0].length;
    // The full stop between two digits is a decimal point, not a sentence end.
    if (
      match[0].includes(".") &&
      index > 0 &&
      end < text.length &&
      /\d/u.test(text[index - 1]) &&
      /\d/u.test(text[end])
    ) {
      continue;
    }
    const phrase = text.slice(start, end).trim();
    if (phrase) phrases.push(phrase);
    start = end;
  }
  const tail = text.slice(start).trim();
  if (tail) phrases.push(tail);
  return phrases;
}
