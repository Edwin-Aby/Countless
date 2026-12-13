import "@fontsource/atkinson-hyperlegible/latin-400.css";
import "@fontsource/atkinson-hyperlegible/latin-700.css";
import "@fontsource/schibsted-grotesk/latin-800.css";
import "@fontsource/schibsted-grotesk/latin-900.css";
import "@fontsource/noto-sans-malayalam/malayalam-400.css";
import "@fontsource/noto-sans-malayalam/malayalam-700.css";
import "./styles.css";
import "./responsive.css";
import { T } from "./i18n.js";
import { malayalamSpeechText } from "./speech-text.js";
import { voiceKey, rankVoices, selectVoice, englishSpeechText, sentencePhrases } from "./voice-options.js";
import {
  parseMoney,
  moneyText,
  countText,
  savingsWeeks,
  weeklyBudget,
  remainingAnchorCount,
  weekKey,
  parseQuestion,
  normalizeIntent,
  splitAmount,
  makeChange,
  classifyUpi,
  validateSharedSettings,
} from "./domain.js";
import { initExtras } from "./extras.js";
import { setupErrors } from "./setup-validation.js";
import { parseSpokenAmount } from "./spoken-amount.js";

/* =========================================================
   Countless UI. All saved personal data stays on this device under "rv1".
   Only explicit AI question/photo actions use the stateless server.
   ========================================================= */

let extras = null,
  lastAskIntent = null,
  askBusy = false,
  askGeneration = 0,
  askController = null,
  priceCommitted = false;
const $ = (s) => document.querySelector(s);
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const num = (v) => parseMoney(v) ?? 0;
const rs = moneyText;
function inputMessage(inputId, errorId, message = "") {
  const input = $(inputId), error = $(errorId);
  error.textContent = message;
  const key = ["price_above_zero", "type_amount_hint"].find((name) => t(name) === message);
  if (key) error.dataset.errorKey = key;
  else delete error.dataset.errorKey;
  if (message) input.setAttribute("aria-invalid", "true");
  else input.removeAttribute("aria-invalid");
}
const countClass = (text) => String(text).length > 8 ? " count-xlong" : String(text).length > 4 ? " count-long" : "";

/* ---------- Interface text, English and Malayalam ---------- */

const L = () => (S.lang === "ml" ? "ml" : "en");
// t('key', {p:'...'}) fills {placeholders}
const t = (k, v = {}) =>
  String(T[L()][k] ?? T.en[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => v[n] ?? "");
function applyText() {
  document.documentElement.lang = L();
  document
    .querySelectorAll("[data-t]")
    .forEach((el) => (el.textContent = t(el.dataset.t)));
  document
    .querySelectorAll("[data-tp]")
    .forEach((el) => (el.placeholder = t(el.dataset.tp)));
  document.querySelectorAll("[data-error-key]").forEach((el) => {
    el.textContent = t(el.dataset.errorKey);
  });
  $("#ck-amt").setAttribute("aria-label", t("price_label"));
  $("#ask-q").setAttribute("aria-label", t("question_label"));
  $("#ask-mic").setAttribute("aria-label", t("mic_label"));
  $("#st-budget-period").setAttribute("aria-label", t("budget_period"));
  document.querySelectorAll("h2").forEach((h) => (h.tabIndex = -1));
  [
    ["s-calm", "calm"],
    ["s-discreet", "discreet"],
    ["s-ear", "ear"],
    ["s-showRupeeAmounts", "show_rupee_amounts"],
  ].forEach(([id, key]) =>
    document.getElementById(id).setAttribute("aria-label", t(key)),
  );
  $("#ask-chips").innerHTML = T[L()].chips
    .map(
      (c) =>
        '<button class="chip" data-q="' + esc(c) + '">' + esc(c) + "</button>",
    )
    .join("");
}

/* ---------- Currency (drawn tiles, colours inspired by the current series) ---------- */
const NOTES = [
  { v: 10, c: "#c08f68" },
  { v: 20, c: "#cdd36a" },
  { v: 50, c: "#86d3e6" },
  { v: 100, c: "#c4b3e6" },
  { v: 200, c: "#f6b73c" },
  { v: 500, c: "#bfc1b3" },
];
const COINS = [
  { v: 1, c: "#d3d5d9" },
  { v: 2, c: "#d3d5d9" },
  { v: 5, c: "#dcb963" },
  { v: 10, c: "#dadce0", bi: 1 },
  { v: 20, c: "#dadce0", bi: 1 },
];
const BREAK = [500, 200, 100, 50, 20, 10, 5, 2, 1]; // order used when breaking an amount into notes

/* ---------- State ---------- */
function cleanVoiceChoices(value) {
  return Object.fromEntries(["en", "ml"].map((lang) => [
    lang,
    typeof value?.[lang] === "string" && value[lang].length <= 1000 ? value[lang] : "",
  ]));
}
const DEFAULTS = {
  anchors: [
    { id: "a1", em: "☕", name: "Chai", plural: "chais", ml: "ചായ", price: 15 },
    {
      id: "a2",
      em: "🍛",
      name: "Lunch",
      plural: "lunches",
      ml: "ഊണ്",
      price: 120,
    },
    {
      id: "a3",
      em: "🛺",
      name: "Auto ride",
      plural: "auto rides",
      ml: "ഓട്ടോ യാത്ര",
      price: 60,
    },
    {
      id: "a4",
      em: "🎬",
      name: "Movie ticket",
      plural: "movie tickets",
      ml: "സിനിമ ടിക്കറ്റ്",
      price: 200,
    },
  ],
  budget: 1500,
  budgetPeriod: "week",
  unit: "a2",
  lang: "en",
  view: "check",
  size: 0,
  theme: "auto",
  calm: false,
  discreet: false,
  ear: false,
  showRupeeAmounts: true,
  voiceChoices: { en: "", ml: "" },
  week: "",
  spends: [], // spends: [{id, amt, at}]
};
let S;
try {
  S = Object.assign(
    structuredClone(DEFAULTS),
    JSON.parse(localStorage.getItem("rv1") || "{}"),
  );
} catch (e) {
  S = structuredClone(DEFAULTS);
}
const cleanSaved = validateSharedSettings({
  anchors: S.anchors,
  budget: S.budget,
  unit: S.unit,
});
if (!cleanSaved) S = structuredClone(DEFAULTS);
else Object.assign(S, cleanSaved);
S.spends = Array.isArray(S.spends)
  ? S.spends.filter(
      (x) =>
        x &&
        typeof x.id === "string" &&
        Number.isFinite(x.amt) &&
        x.amt > 0 &&
        x.amt <= 10000000 &&
        Number.isFinite(x.at),
    )
  : [];
S.lang = S.lang === "ml" ? "ml" : "en";
S.size = [0, 1, 2].includes(S.size) ? S.size : 0;
S.theme = ["auto", "light", "dark"].includes(S.theme) ? S.theme : "auto";
S.budgetPeriod = S.budgetPeriod === "month" ? "month" : "week";
["calm", "discreet", "ear"].forEach((key) => (S[key] = S[key] === true));
S.showRupeeAmounts = S.showRupeeAmounts !== false;
S.voiceChoices = cleanVoiceChoices(S.voiceChoices);
let persistedSnapshot = structuredClone(S);
function readLatest() {
  try {
    const latest = JSON.parse(localStorage.getItem("rv1") || "null");
    const clean = validateSharedSettings(latest);
    if (!clean || !Array.isArray(latest.spends)) return null;
    const state = {
      ...structuredClone(DEFAULTS),
      ...latest,
      ...clean,
      spends: latest.spends.filter(
        (x) =>
          x &&
          typeof x.id === "string" &&
          parseMoney(x.amt) !== null &&
          x.amt > 0 &&
          Number.isFinite(x.at),
      ),
    };
    state.lang = state.lang === "ml" ? "ml" : "en";
    state.size = [0, 1, 2].includes(state.size) ? state.size : 0;
    state.theme = ["auto", "light", "dark"].includes(state.theme)
      ? state.theme
      : "auto";
    state.budgetPeriod = state.budgetPeriod === "month" ? "month" : "week";
    ["calm", "discreet", "ear"].forEach(
      (key) => (state[key] = state[key] === true),
    );
    state.showRupeeAmounts = state.showRupeeAmounts !== false;
    state.voiceChoices = cleanVoiceChoices(state.voiceChoices);
    return state;
  } catch {
    return null;
  }
}
function save({ replace = false } = {}) {
  try {
    const latest = replace ? null : readLatest(),
      currentWeek = weekKey();
    if (S.week !== currentWeek) {
      S.week = currentWeek;
      S.spends = [];
    }
    if (latest) {
      const merged = { ...latest, view: S.view };
      // Only fields changed in this tab replace the latest saved values.
      for (const key of Object.keys(S))
        if (
          key !== "spends" && key !== "voiceChoices" &&
          JSON.stringify(S[key]) !== JSON.stringify(persistedSnapshot[key])
        )
          merged[key] = S[key];
      merged.voiceChoices = { ...latest.voiceChoices };
      for (const lang of ["en", "ml"])
        if (S.voiceChoices[lang] !== persistedSnapshot.voiceChoices[lang])
          merged.voiceChoices[lang] = S.voiceChoices[lang];
      if (
        ["anchors", "budget", "budgetPeriod", "unit"].some(
          (key) =>
            JSON.stringify(S[key]) !== JSON.stringify(persistedSnapshot[key]),
        )
      )
        Object.assign(merged, {
          anchors: S.anchors,
          budget: S.budget,
          budgetPeriod: S.budgetPeriod,
          unit: S.unit,
        });
      const before =
        persistedSnapshot.week === currentWeek ? persistedSnapshot.spends : [];
      const beforeIds = new Set(before.map((x) => x.id)),
        nowIds = new Set(S.spends.map((x) => x.id));
      const removed = new Set(
        before.filter((x) => !nowIds.has(x.id)).map((x) => x.id),
      );
      const rows =
        latest.week === currentWeek
          ? latest.spends.filter((x) => !removed.has(x.id))
          : [];
      const rowIds = new Set(rows.map((x) => x.id));
      for (const row of S.spends)
        if (!beforeIds.has(row.id) && !rowIds.has(row.id)) {
          rows.push(row);
          rowIds.add(row.id);
        }
      merged.spends = rows.sort((a, b) => a.at - b.at);
      merged.week = currentWeek;
      S = merged;
    }
    localStorage.setItem("rv1", JSON.stringify(S));
    persistedSnapshot = structuredClone(S);
  } catch {
    setTimeout(() => toast(t("storage_error")), 0);
  }
}

if (S.week !== weekKey()) {
  S.week = weekKey();
  S.spends = [];
  save();
}

/* ---------- Turning rupees into anchors ---------- */
const plural = (a) => a.plural || pluralize(a.name);
function pluralize(w) {
  w = w.trim();
  if (/(s|x|ch|sh)$/i.test(w)) return w + "es";
  if (/[^aeiou]y$/i.test(w)) return w.slice(0, -1) + "ies";
  return w + "s";
}
const valid = () => S.anchors.filter((a) => a.price > 0 && a.name.trim());
function roundN(n) {
  if (n >= 10) return { n: Math.round(n), s: countText(Math.round(n)) }; // halves under 10
  return halfCount(Math.round(n * 2) / 2);
}
function halfCount(n) {
  const whole = Math.floor(n);
  return { n, s: n % 1 ? (whole ? countText(whole) : "") + "½" : countText(whole) };
}

// The easiest anchor: the budget unit if it gives 1 to 12, else the priciest that fits once.
// Returns English and Malayalam wording for screen and for speech.
function inAnchors(amt, forceId, { remaining = false } = {}) {
  const list = valid().sort((a, b) => b.price - a.price);
  if (!list.length || amt <= 0) return null;
  let a = forceId ? list.find((x) => x.id === forceId) : null;
  const u = list.find((x) => x.id === S.unit);
  if (!a && u && amt / u.price >= 1 && amt / u.price <= 12) a = u;
  if (!a) a = list.find((x) => amt / x.price >= 1) || list[list.length - 1];
  const raw = amt / a.price,
    r = remaining ? halfCount(remainingAnchorCount(amt, a.price)) : roundN(raw),
    mlName = a.ml || a.name;
  const tiny = raw < 0.5;
  const enWord =
    tiny || r.n <= 1 ? a.name.toLowerCase() : plural(a).toLowerCase();
  const o = {
    a,
    raw,
    r,
    ns: tiny ? (L() === "ml" ? "പകുതിയിൽ താഴെ" : "Under ½") : r.s,
    word: L() === "ml" ? mlName : enWord,
    en: (tiny ? "less than half a" : r.s) + " " + enWord,
    mlShow: tiny ? "പകുതി " + mlName + "യിൽ താഴെ" : r.s + " " + mlName,
    mlSay: tiny
      ? "അര " + mlName + "യിൽ താഴെ"
      : r.s.replace("½", " അര") + " " + mlName,
  };
  o.show = L() === "ml" ? o.mlShow : o.en; // what goes on screen
  return o;
}
// Only these quiet result lines follow the global switch; inputs and payment notes do not.
function rupeeLine(amount, context = "") {
  if (!S.showRupeeAmounts) return "";
  const text = context ? t(context, { a: rs(amount) }) : rs(amount);
  if (S.discreet)
    return '<button type="button" class="rupee-reveal" data-reveal-rupees data-reveal-text="' +
      esc(text) + '">' + esc(t("tap_to_show_rupees")) + '</button>';
  return '<span class="rupee-line">' + esc(text) + "</span>";
}
function remainingRupeeLine(amount) {
  return rupeeLine(Math.abs(amount), amount < 0 ? "rupees_over_budget" : "rupees_left_week");
}
function anchorLine(anchor) {
  if (!anchor) return "";
  const text = anchor.raw < 0.5 ? anchor.show : t("about_anchor", { p: anchor.show });
  return '<p class="anchor-line">' + esc(text) + "</p>";
}
function cashSpeech(anchor, amount) {
  const en = anchor ? anchor.en.replace(/(\d+)½/g, "$1 and a half").replace("½", "half") : "",
    ml = anchor ? anchor.mlShow : "";
  return {
    en: spokenMoney(amount) + "." + (anchor ? " " + (anchor.raw < 0.5 ? en : T.en.about_anchor.replace("{p}", en)) + "." : ""),
    ml: spokenMoney(amount, "ml") + "." + (anchor ? " " + (anchor.raw < 0.5 ? ml : T.ml.about_anchor.replace("{p}", ml)) + "." : ""),
  };
}
function spokenMoney(amount, lang = "en") {
  const paise = Math.round(Math.abs(amount) * 100),
    rupees = Math.floor(paise / 100),
    cents = paise % 100;
  if (lang === "ml") return rs(paise / 100);
  if (!paise) return "0 rupees";
  if (!rupees) return cents + " paise";
  return (
    rupees +
    (rupees === 1 ? " rupee" : " rupees") +
    (cents ? " and " + cents + " paise" : "")
  );
}
function anchorSpeech(anchor, amount) {
  const en = anchor.en.replace(/(\d+)½/g, "$1 and a half").replace("½", "half");
  return {
    en: en.charAt(0).toUpperCase() + en.slice(1) + ". " + T.en.spoken_amount.replace("{a}", spokenMoney(amount)),
    ml: anchor.mlShow + ". " + T.ml.spoken_amount.replace("{a}", spokenMoney(amount, "ml")),
  };
}
function remainingSpeech(amount) {
  const phrase = leftPhrase(amount);
  const key = amount < 0 ? "spoken_over_budget" : "spoken_left_week";
  return {
    en: phrase.en.replace(/(\d+)½/g, "$1 and a half") + ". " + T.en[key].replace("{a}", spokenMoney(amount)),
    ml: phrase.ml + ". " + T.ml[key].replace("{a}", spokenMoney(amount, "ml")),
  };
}
function frame(x, cap = 30) {
  // picture tiles in groups of five, with a half tile and a cap
  if (!x) return "";
  const whole = Math.floor(x.r.n),
    half = x.raw >= 0.5 ? x.r.n % 1 : 1,
    e = esc(x.a.em),
    cells = [];
  for (let i = 0; i < Math.min(whole, cap); i++)
    cells.push(
      '<span class="t" style="animation-delay:' +
        i * 25 +
        'ms">' +
        e +
        "</span>",
    );
  if (half && whole < cap)
    cells.push('<span class="t half"><span>' + e + "</span></span>");
  if (whole > cap)
    cells.push('<span class="t more">+' + countText(whole - cap) + "</span>");
  let h = "";
  for (let i = 0; i < cells.length; i += 5)
    h += '<div class="five">' + cells.slice(i, i + 5).join("") + "</div>";
  return '<div class="frame pop" aria-hidden="true">' + h + "</div>";
}

/* ---------- Read-aloud, vibration and discreet mode ---------- */
let voices = [],
  speechGeneration = 0,
  speechPauseTimer,
  activeUtterances = [],
  activeReading = null,
  pausedReading = null;
function renderVoiceSettings() {
  const select = $("#st-voice"),
    ranked = rankVoices(voices, L()),
    saved = ranked.find((v) => voiceKey(v) === S.voiceChoices[L()]),
    shortlist = ranked.slice(0, 6);
  if (saved && !shortlist.includes(saved)) shortlist[shortlist.length - 1] = saved;
  select.innerHTML = '<option value="">' + esc(t(ranked.length ? "voice_auto" : "voice_none")) + '</option>' +
    shortlist.map((v) => '<option value="' + esc(voiceKey(v)) + '">' +
      esc((v.name || v.lang) + " · " + v.lang) + '</option>').join("");
  select.value = saved ? voiceKey(saved) : "";
  select.disabled = ranked.length === 0;
  $("#st-voice-test").disabled = !("speechSynthesis" in window);
  const feedback = $("#st-voice-feedback");
  if (!feedback.firstChild) feedback.innerHTML = speechFallback("voice-test");
}
const loadVoices = () => {
  try {
    voices = speechSynthesis.getVoices();
    if (voices.some((v) => /^ml/i.test(v.lang))) hideSpeechFallbacks();
  } catch (e) { voices = []; }
  renderVoiceSettings();
};
if ("speechSynthesis" in window) {
  loadVoices();
  if (speechSynthesis.addEventListener)
    speechSynthesis.addEventListener("voiceschanged", loadVoices);
  else speechSynthesis.onvoiceschanged = loadVoices;
}
function stopSpeech() {
  speechGeneration++;
  clearTimeout(speechPauseTimer);
  speechPauseTimer = undefined;
  activeUtterances = [];
  activeReading = null;
  pausedReading = null;
  document.querySelectorAll(".speech-controls").forEach((group) => updateSpeechControls(group));
  try {
    if ("speechSynthesis" in window) speechSynthesis.cancel();
  } catch (e) {}
}
function updateSpeechControls(group, state = "stopped") {
  if (!group?.isConnected) return;
  const pause = group.querySelector("[data-speech-pause]"),
    stop = group.querySelector("[data-speech-stop]");
  if (!pause || !stop) return;
  pause.textContent = t(state === "paused" ? "resume_reading" : "pause_reading");
  pause.dataset.speechMode = state === "paused" ? "resume" : "pause";
  pause.disabled = state === "stopped";
  stop.disabled = state === "stopped";
}
function pauseReading(group) {
  if (pausedReading?.controls === group) {
    const reading = pausedReading;
    pausedReading = null;
    speak(reading.key, reading.quiet, reading.language, reading.controls);
    return;
  }
  if (!activeReading || (group && activeReading.controls !== group)) return;
  pausedReading = activeReading;
  speechGeneration++;
  clearTimeout(speechPauseTimer);
  speechPauseTimer = undefined;
  activeUtterances = [];
  activeReading = null;
  try {
    if ("speechSynthesis" in window) speechSynthesis.cancel();
  } catch (e) {}
  updateSpeechControls(group, "paused");
}
function hideSpeechFallbacks() {
  document.querySelectorAll("[data-speech-fallback]").forEach((el) => {
    el.hidden = true;
  });
}
function showSpeechFallback(key) {
  const note = document.querySelector('[data-speech-fallback="' + key + '"]');
  if (note) note.hidden = false;
}
function speak(key, quiet, language = L(), controls = null) {
  const result = SAY[key];
  if (!result) return;
  if (!("speechSynthesis" in window)) {
    if (language === "ml") showSpeechFallback(key);
    else toast(t("no_tts"));
    return;
  }
  try {
    // Android may return no voices at startup; refresh on each explicit tap too.
    loadVoices();
    stopSpeech();
    const voice = selectVoice(voices, language, S.voiceChoices[language]);
    if (language === "ml" && !voice) {
      showSpeechFallback(key);
      return;
    }
    const text = language === "ml" ? malayalamSpeechText(result.ml) : englishSpeechText(result.en),
      phrases = sentencePhrases(text),
      generation = speechGeneration;
    activeReading = { key, quiet, language, controls, generation };
    updateSpeechControls(controls, "playing");
    hideSpeechFallbacks();
    const failed = (event = {}) => {
      if (generation !== speechGeneration) return;
      if (event.error === "canceled" || event.error === "interrupted") return;
      stopSpeech();
      if (language === "ml" && L() === "ml") showSpeechFallback(key);
      else toast(t("no_tts"));
    };
    // Keep strong references until playback ends (some mobile engines need this).
    activeUtterances = phrases.map((phrase) => {
      const u = new SpeechSynthesisUtterance(phrase);
      u.lang = language === "ml" ? "ml-IN" : "en-IN";
      if (voice) u.voice = voice;
      u.rate = 0.9;
      u.pitch = 1.0;
      if (quiet) u.volume = 0.35;
      return u;
    });
    const play = (index) => {
      if (generation !== speechGeneration) return;
      const u = activeUtterances[index];
      if (!u) return;
      u.onerror = failed;
      u.onend = () => {
        if (generation !== speechGeneration) return;
        if (index + 1 < activeUtterances.length)
          speechPauseTimer = setTimeout(() => play(index + 1), 180);
        else {
          activeUtterances = [];
          if (activeReading?.generation === generation) {
            updateSpeechControls(controls);
            activeReading = null;
          }
        }
      };
      try { speechSynthesis.speak(u); } catch (e) { failed(); }
    };
    play(0);
  } catch (e) {
    stopSpeech();
    if (language === "ml") showSpeechFallback(key);
    else toast(t("no_tts"));
  }
}
const SAY = {};
function speechFallback(key, cls = "") {
  return '<div class="speech-fallback" data-speech-fallback="' + key +
    '" hidden><p role="status" lang="ml">' + esc(T.ml.no_voice_ml) +
    '</p><div class="speech-controls"><button class="btn ' + cls + '" type="button" lang="en" data-say-en="' +
    key + '">' + esc(T.en.read_english) + '</button>' + speechControlButtons() + '</div></div>';
}
function speechControlButtons() {
  return '<button class="btn speech-control" type="button" data-speech-pause disabled>' +
    esc(t("pause_reading")) + '</button><button class="btn speech-control" type="button" data-speech-stop disabled>' +
    esc(t("stop_reading")) + '</button>';
}
const sayBtn = (key, cls = "") =>
  '<div class="speech-controls"><button type="button" class="btn ' +
  cls +
  '" data-say="' +
  key +
  '"><svg><use href="#i-say"/></svg>' +
  esc(t("read")) +
  '</button>' + speechControlButtons() + '</div>' + speechFallback(key, cls);
$("#st-voice").onchange = () => {
  const key = $("#st-voice").value;
  if (key && !rankVoices(voices, L()).some((v) => voiceKey(v) === key)) return;
  stopSpeech();
  S.voiceChoices[L()] = key;
  save();
  renderVoiceSettings();
};
$("#st-voice-test").onclick = () => {
  SAY["voice-test"] = { en: T.en.voice_sample, ml: T.ml.voice_sample };
  speak("voice-test", S.discreet, L(), $("#st-voice-test").closest(".speech-controls"));
};
// Result updates never announce themselves; audio and vibration require a user tap.
function announce() {}

/* ---------- Budget ---------- */
function ensureWeek() {
  const key = weekKey();
  if (S.week !== key) {
    S.week = key;
    S.spends = [];
    save();
    return true;
  }
  return false;
}
const spent = () => {
  ensureWeek();
  return (
    Math.round(S.spends.reduce((sum, x) => sum + Math.round(x.amt * 100), 0)) /
    100
  );
};
const weeklyAllowance = () => weeklyBudget(S.budget, S.budgetPeriod);
const left = () => Math.round((weeklyAllowance() - spent()) * 100) / 100;
const unitAnchor = () => valid().find((a) => a.id === S.unit) || valid()[0];
function leftPhrase(l) {
  // {show, en, ml} for "About 8 lunches left this week"
  const a = unitAnchor();
  if (!a) return { show: "", en: "", ml: "" };
  if (Math.round(l * 100) === 0)
    return { show: t("no_money"), en: T.en.no_money, ml: T.ml.no_money };
  const x = inAnchors(Math.abs(l), a.id, { remaining: l > 0 }),
    k = l < 0 ? "over_by" : "left_week";
  const en = T.en[k].replace("{p}", x.en),
    ml = T.ml[k].replace("{p}", x.mlShow);
  return {
    show: t(k, { p: x.show }),
    en: en.charAt(0).toUpperCase() + en.slice(1),
    ml,
  };
}
function budgetTiles(buy = 0) {
  const a = unitAnchor();
  if (!a) return "";
  const total = weeklyAllowance() / a.price,
    used = spent() / a.price,
    purchase = buy / a.price,
    remaining = remainingAnchorCount(Math.max(0, left() - buy), a.price),
    remainingEnd = used + purchase + remaining,
    displayedTotal = Math.min(total, Math.max(0, remainingEnd));
  const cells = [];
  const cap = Math.min(50, Math.ceil(total > 50 ? total : displayedTotal));
  for (let i = 0; i < cap; i++) {
    // Every square remains exactly one budget anchor; never silently change its scale.
    const scale = 1,
      start = i,
      end = Math.min(total, i + 1);
    const portions = [
      ["spent", Math.max(0, Math.min(end, used) - start)],
      [
        "buy",
        Math.max(0, Math.min(end, used + purchase) - Math.max(start, used)),
      ],
    ];
    portions.push([
      "left",
      Math.max(
        0,
        Math.min(end, remainingEnd) - Math.max(start, used + purchase),
      ),
    ]);
    let offset = 0;
    const inner = portions
      .map(([kind, size]) => {
        const left = (offset / scale) * 100;
        offset += size;
        return `<i class="${kind}" style="left:${left}%;width:${(size / scale) * 100}%"></i>`;
      })
      .join("");
    cells.push(`<span class="bt">${inner}</span>`);
  }
  let groups = "";
  for (let i = 0; i < cells.length; i += 5)
    groups += '<div class="five">' + cells.slice(i, i + 5).join("") + "</div>";
  const name = L() === "ml" ? a.ml || a.name : a.name.toLowerCase();
  return (
    '<div class="bframe" role="img" aria-label="' +
    esc(leftPhrase(left() - buy).show) +
    '">' +
    groups +
    (total > 50
      ? '<span class="muted">+' +
        esc(roundN(total - 50).s) +
        " " +
        esc(L() === "ml" ? a.ml || a.name : plural(a)) +
        "</span>"
      : "") +
    '</div><div class="key"><span><i style="background:var(--spent)"></i>' +
    esc(t("spent")) +
    "</span>" +
    (buy
      ? '<span><i style="background:var(--sun)"></i>' +
        esc(t("this_buy")) +
        "</span>"
      : "") +
    '<span><i style="background:var(--acc)"></i>' +
    esc(t("left_k")) +
    "</span><span>" +
    esc(t("square", { x: name })) +
    "</span></div>"
  );
}

/* =========================================================
   1. CHECK A PRICE
   ========================================================= */
function priceStage(amt, key) {
  // shared by Price and Ask: big count, tiles, second anchor
  const x = inAnchors(amt);
  const allowance = weeklyAllowance(),
    weeks = x.raw > 100 && allowance > 0
      ? t("budget_weeks", { n: countText(Math.round(amt / allowance * 10) / 10) })
      : "";
  const others = valid()
    .filter((a) => a.id !== x.a.id)
    .sort((a, b) => a.price - b.price);
  const alt = others.length ? inAnchors(amt, others[0].id) : null;
  return (
    '<div class="stage"><p class="kick">' +
    esc(S.showRupeeAmounts ? t("thats_about") : t("is_about", { a: rs(amt) })) +
    "</p>" +
    '<div class="hero"><span class="n' +
    (x.raw < 0.5 ? " txt" : countClass(x.ns)) +
    '">' +
    esc(x.ns) +
    '</span><span class="w">' +
    esc(x.word) +
    "</span></div>" +
    rupeeLine(amt) +
    (weeks ? '<p class="alt" data-budget-weeks>' + esc(weeks) + '</p>' : "") +
    frame(x) +
    (alt && alt.raw >= 1
      ? '<div class="anchor-alternative"><p class="alt">' +
        esc(t("or_about")) +
        " <b>" +
        esc(alt.show) +
        "</b></p></div>"
      : "") +
    '<div class="row">' +
    sayBtn(key, "onstage") +
    "</div></div>"
  );
}
function renderCheck() {
  const value = parseMoney($("#ck-amt").value),
    amt = value ?? 0,
    out = $("#ck-out");
  if (value === null || amt <= 0) {
    inputMessage("#ck-amt", "#ck-error", t("price_above_zero"));
    out.innerHTML = "";
    return;
  }
  inputMessage("#ck-amt", "#ck-error");
  if (!inAnchors(amt)) {
    out.innerHTML = '<div class="dlg">' + esc(t("no_anchor")) + "</div>";
    return;
  }
  const x = inAnchors(amt),
    after = Math.round((left() - (priceCommitted ? 0 : amt)) * 100) / 100,
    lp = leftPhrase(after),
    spoken = anchorSpeech(x, amt),
    remaining = remainingSpeech(after);
  SAY.check = {
    en: spoken.en + " " + T.en[priceCommitted ? "wk_title" : "if_buy"] + ": " + remaining.en,
    ml: spoken.ml + " " + T.ml[priceCommitted ? "wk_title" : "if_buy"] + ": " + remaining.ml,
  };
  out.innerHTML =
    priceStage(amt, "check") +
    '<div class="card"><h3>' +
    esc(t(priceCommitted ? "wk_title" : "if_buy")) +
    "</h3>" +
    budgetTiles(priceCommitted ? 0 : amt) +
    '<p class="big" style="margin-top:12px">' +
    esc(lp.show) +
    "</p>" +
    remainingRupeeLine(after) +
    '<div class="row"><button class="btn sun" id="ck-buy">' +
    esc(t("bought")) +
    '</button><button class="btn" id="ck-change">' +
    esc(t("count_change")) +
    "</button></div></div>";
  const purchaseButton = $("#ck-buy");
  purchaseButton.disabled = priceCommitted;
  if (priceCommitted) purchaseButton.textContent = t("added_week");
  purchaseButton.onclick = () => {
    if (priceCommitted) return;
    priceCommitted = true;
    purchaseButton.disabled = true;
    addSpend(amt);
    renderCheck();
  };
  $("#ck-change").onclick = () => {
    $("#ch-bill").value = amt;
    tray = [];
    go("change");
  };
  announce("check", left() - amt < 0 ? "warn" : "ok");
}
function revealPriceResult() {
  // Centre the number in the usable viewport above the fixed bottom tabs.
  $("#ck-amt").blur();
  requestAnimationFrame(() => {
    const number = $("#ck-out .hero .n");
    if (S.view !== "check" || !number) return;
    const viewport = window.visualViewport;
    const top = (viewport?.offsetTop || 0) + 16;
    const viewportBottom =
      (viewport?.offsetTop || 0) + (viewport?.height || window.innerHeight);
    const tabs = $("nav > div").getBoundingClientRect();
    const bottom =
      Math.min(viewportBottom, tabs.height ? tabs.top : viewportBottom) - 16;
    const rect = number.getBoundingClientRect();
    const targetTop = top + Math.max(0, (bottom - top - rect.height) / 2);
    const reducedMotion = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    window.scrollTo({
      top: Math.max(0, window.scrollY + rect.top - targetTop),
      behavior: S.calm || reducedMotion ? "instant" : "smooth",
    });
  });
}
function showPriceResult() {
  priceCommitted = false;
  renderCheck();
  revealPriceResult();
}
$("#ck-go").onclick = showPriceResult;
$("#ck-amt").addEventListener("input", () => {
  priceCommitted = false;
  inputMessage("#ck-amt", "#ck-error");
  $("#ck-out").innerHTML = "";
});
$("#ck-amt").addEventListener("keydown", (e) => {
  if (e.key === "Enter") showPriceResult();
});
$("#ck-chips").onclick = (e) => {
  const c = e.target.closest("[data-amt]");
  if (!c) return;
  $("#ck-amt").value = c.dataset.amt;
  showPriceResult();
};

/* =========================================================
   2. ASK COUNTLESS: AI extracts operands, ordinary code does the maths.
   Use the on-phone reader first; AI is only for an unknown local question.
   ========================================================= */

function paiseNote(amount) {
  const paise = Math.round((amount - Math.floor(amount)) * 100);
  return paise
    ? '<p class="alt">' +
        esc(t("paise_change", { a: rs(paise / 100) })) +
        "</p>"
    : "";
}
function moneyTiles(amount) {
  return (
    '<div class="tiles">' +
    breakdown(amount)
      .map((m) => tile(m, m.kind, "show"))
      .join("") +
    "</div>" +
    paiseNote(amount)
  );
}
function renderAsk(intent = lastAskIntent) {
  const out = $("#ask-out");
  const p = normalizeIntent(intent || parseQuestion($("#ask-q").value));
  lastAskIntent = p;
  if (p.type === "unknown") {
    out.innerHTML =
      '<div class="verdict warn"><svg><use href="#i-warn"/></svg><div><strong>' +
      esc(t("unknown")) +
      "</strong></div></div>";
    return;
  }
  if (p.type === "split") {
    const split = splitAmount(p.amount, p.people),
      base = split.base,
      x = base > 0 ? inAnchors(base) : null;
    const high = Math.max(...split.shares),
      extra = split.shares.filter((v) => v > base).length;
    const people = split.shares
      .map((share, i) => {
        const anchor = share > 0 ? inAnchors(share) : null;
        return (
          '<div class="person"><small>' +
          esc(t("person", { n: i + 1 })) +
          '</small><b class="cash-amount">' +
          esc(rs(share)) +
          "</b>" +
          anchorLine(anchor) +
          moneyTiles(share) +
          "</div>"
        );
      })
      .join("");
    const uneven = extra
      ? t(extra === 1 ? "uneven1" : "uneven", {
          k: extra,
          b1: rs(high),
          b: rs(base),
        })
      : "";
    const spokenShares = (lang) =>
      split.shares
        .map((share, i) => {
          const label = T[lang].person.replace("{n}", i + 1),
            anchor = share > 0 ? inAnchors(share) : null;
          return label + ": " + cashSpeech(anchor, share)[lang];
        })
        .join(" ");
    SAY.ask = {
      en: T.en.each_pays + ". " + spokenShares("en"),
      ml: T.ml.each_pays + ". " + spokenShares("ml"),
    };
    out.innerHTML =
      '<div class="stage"><p class="kick">' +
      esc(rs(p.amount) + " · " + t("people_n", { n: p.people })) +
      '</p><p class="kick" style="margin-top:12px">' +
      esc(t("each_pays")) +
      '</p><div class="hero"><span class="n mid cash-amount">' +
      esc(rs(base)) +
      "</span></div>" +
      anchorLine(x) +
      (uneven ? '<p class="alt">' + esc(uneven) + "</p>" : "") +
      '<div class="people">' +
      people +
      '</div><div class="row">' +
      sayBtn("ask", "onstage") +
      "</div></div>";
    announce("ask", "ok");
    return;
  }
  if (p.type === "afford") {
    const after = Math.round((left() - p.amount) * 100) / 100,
      lp = leftPhrase(after);
    const level = after < 0 ? "bad" : after < weeklyAllowance() * 0.25 ? "warn" : "ok",
      key =
        level === "bad"
          ? "afford_no"
          : level === "warn"
            ? "afford_tight"
            : "afford_yes";
    const spoken = anchorSpeech(inAnchors(p.amount), p.amount),
      remaining = remainingSpeech(after);
    SAY.ask = {
      en: spoken.en + " " + T.en[key] + ". " + remaining.en,
      ml: spoken.ml + " " + T.ml[key] + ". " + remaining.ml,
    };
    out.innerHTML =
      '<div class="verdict ' +
      level +
      '"><svg><use href="#' +
      (level === "ok" ? "i-ok" : level === "warn" ? "i-warn" : "i-stop") +
      '"/></svg><div><strong>' +
      esc(t(key)) +
      "</strong><p>" +
      esc(lp.show) +
      "</p>" +
      remainingRupeeLine(after) +
      "</div></div>" +
      priceStage(p.amount, "ask") +
      '<div class="card"><h3>' +
      esc(t("if_buy")) +
      "</h3>" +
      budgetTiles(p.amount) +
      "</div>";
    announce("ask", level);
    return;
  }
  if (p.type === "compare") {
    const difference = Math.abs(Math.round((p.a - p.b) * 100) / 100),
      x = inAnchors(p.a),
      y = inAnchors(p.b, x.a.id),
      max = Math.max(p.a, p.b),
      min = Math.min(p.a, p.b),
      differenceAnchor = difference ? inAnchors(difference, x.a.id) : null;
    const anchorText = (anchor) =>
        anchor.raw < 0.5 ? anchor.show : t("about_anchor", { p: anchor.show }),
      anchorSpeechText = (anchor, language) => {
        const text =
          language === "ml"
            ? anchor.mlShow
            : anchor.en.replace(/(\d+)½/g, "$1 and a half").replace("½", "half");
        return anchor.raw < 0.5
          ? text
          : T[language].about_anchor.replace("{p}", text);
      },
      summary = difference
        ? t("compare_summary", { a: rs(max), b: rs(min) })
        : t("same_price"),
      differenceText = difference
        ? t("anchor_difference", {
            a: rs(difference),
            p: anchorText(differenceAnchor),
          })
        : "";
    const first = anchorSpeech(x, p.a),
      second = anchorSpeech(y, p.b);
    const comparisonSpeech = (language) => {
      if (!difference) return T[language].same_price;
      const spokenAnchor = anchorSpeechText(differenceAnchor, language);
      return (
        T[language].compare_summary
          .replace("{a}", rs(max))
          .replace("{b}", rs(min)) +
        " " +
        T[language].diff_is.replace("{p}", spokenAnchor) +
        " " +
        T[language].spoken_amount.replace(
          "{a}",
          spokenMoney(difference, language),
        )
      );
    };
    SAY.ask = {
      en:
        T.en.option_a + ": " + first.en + " " + T.en.option_b + ": " + second.en + " " + comparisonSpeech("en"),
      ml:
        T.ml.option_a + ": " + first.ml + " " + T.ml.option_b + ": " + second.ml + " " + comparisonSpeech("ml"),
    };
    out.innerHTML =
      '<div class="stage"><p class="kick">' +
      esc(t("compare_title")) +
      '</p><div class="hero"><span class="w">' +
      esc(summary) +
      '</span></div>' +
      '<div class="row">' +
      sayBtn("ask", "onstage") +
      '</div></div><div class="card"><h3>' +
      esc(t("side")) +
      '</h3><div class="ask-comparison"><div class="comparison-option"><p class="lab">' +
      esc(t("option_a")) +
      '</p><p class="big">' + esc(anchorText(x)) + '</p>' + rupeeLine(p.a) +
      '<div class="bar"><i style="width:' +
      (p.a / max) * 100 +
      '%"></i></div></div><div class="comparison-option"><p class="lab">' +
      esc(t("option_b")) +
      '</p><p class="big">' + esc(anchorText(y)) + '</p>' + rupeeLine(p.b) +
      '<div class="bar"><i style="width:' +
      (p.b / max) * 100 +
      '%"></i></div></div>' +
      (difference
        ? '<p class="alt" style="margin-top:20px">' + esc(differenceText) + "</p>"
        : "") +
      "</div>";
    announce("ask", "ok");
    return;
  }
  if (p.type === "save_time" || p.type === "save_goal") {
    const goal = inAnchors(p.amount),
      rates = p.type === "save_time" ? [p.perWeek] : [100, 200, 500];
    const plans = rates.map((rate) => ({ rate, weeks: savingsWeeks(p.amount, rate) }));
    const goalSpeech = anchorSpeech(goal, p.amount);
    SAY.ask = Object.fromEntries(["en", "ml"].map((language) => [language,
      (p.type === "save_time" ? countText(plans[0].weeks) + " " + T[language].weeks_word + ". " : "") +
      T[language].savings_goal + ": " + goalSpeech[language] + " " +
      plans.map((plan) => T[language].savings_rate_plan.replace("{a}", rs(plan.rate)).replace("{n}", countText(plan.weeks))).join(" ")
    ]));
    const goalBody = '<p class="big">' + esc(goal.show) + '</p>' + rupeeLine(p.amount) + frame(goal);
    const options = '<div class="card"><h3>' + esc(t("savings_options")) + '</h3><div class="savings-options">' +
      plans.map((plan) => '<div class="saving-option" data-savings-rate="' + plan.rate + '"><p><b data-save-weeks="' + plan.weeks + '">' +
        esc(countText(plan.weeks)) + '</b> ' + esc(t("weeks_word")) + '</p><p>' +
        esc(t("savings_rate_plan", { a: rs(plan.rate), n: countText(plan.weeks) })) + '</p></div>').join("") + '</div></div>';
    out.innerHTML = p.type === "save_time"
      ? '<div class="stage"><p class="kick">' + esc(t("savings_time")) + '</p><div class="hero"><span class="n' + countClass(countText(plans[0].weeks)) + '">' +
        esc(countText(plans[0].weeks)) + '</span><span class="w">' + esc(t("weeks_word")) + '</span></div><p class="alt">' +
        esc(t("savings_rate_plan", { a: rs(p.perWeek), n: countText(plans[0].weeks) })) + '</p><div class="row">' + sayBtn("ask", "onstage") +
        '</div></div><div class="card savings-goal"><h3>' + esc(t("savings_goal")) + '</h3>' + goalBody + '</div>'
      : '<div class="stage savings-goal"><p class="kick">' + esc(t("savings_goal")) + '</p><div class="hero"><span class="n' + countClass(goal.ns) + '">' +
        esc(goal.ns) + '</span><span class="w">' + esc(goal.word) + '</span></div>' + rupeeLine(p.amount) + frame(goal) +
        '<div class="row">' + sayBtn("ask", "onstage") + '</div></div>' + options;
    announce("ask", "ok");
    return;
  }
  if (p.type === "save") {
    const perWeek = Math.ceil(Math.round(p.amount * 100) / p.weeks) / 100,
      x = inAnchors(perWeek),
      uneven = Math.round(p.amount * 100) % p.weeks !== 0;
    const en =
        T.en.saving_plan.replace("{a}", rs(perWeek)).replace("{n}", p.weeks) +
        (uneven ? " " + T.en.saving_last_week : ""),
      ml =
        T.ml.saving_plan.replace("{a}", rs(perWeek)).replace("{n}", p.weeks) +
        (uneven ? " " + T.ml.saving_last_week : "");
    const spoken = anchorSpeech(x, perWeek);
    SAY.ask = { en: spoken.en + " " + en, ml: spoken.ml + " " + ml };
    out.innerHTML =
      '<div class="stage"><p class="kick">' +
      esc(t("saving_title")) +
      '</p><div class="hero"><span class="n' + countClass(x.ns) + '">' +
      esc(x.ns) +
      '</span><span class="w">' +
      esc(x.word) +
      "</span></div>" +
      rupeeLine(perWeek) +
      frame(x) +
      '<p class="alt">' +
      esc(t("saving_plan", { a: rs(perWeek), n: p.weeks })) +
      (uneven ? " " + esc(t("saving_last_week")) : "") +
      '</p><div class="row">' +
      sayBtn("ask", "onstage") +
      "</div></div>";
    announce("ask", "ok");
    return;
  }
  const x = inAnchors(p.amount);
  SAY.ask = anchorSpeech(x, p.amount);
  out.innerHTML = priceStage(p.amount, "ask");
  announce("ask", "ok");
}
async function askQuestion() {
  const question = $("#ask-q").value.trim();
  if (!question) return;
  const local = normalizeIntent(parseQuestion(question));
  const submit = $("#ask-go");
  if (local.type !== "unknown") {
    // A pending AI response must never overwrite a newer local answer.
    askGeneration++;
    askController?.abort();
    askController = null;
    askBusy = false;
    submit.disabled = false;
    submit.textContent = t("ask_btn");
    $("#ask-out").removeAttribute("aria-busy");
    renderAsk(local);
    return;
  }
  if (askBusy) return;
  if (!navigator.onLine) {
    renderAsk(local);
    toast(t("offline_note"));
    return;
  }
  askBusy = true;
  const generation = ++askGeneration;
  submit.disabled = true;
  submit.textContent = t("processing");
  $("#ask-out").setAttribute("aria-busy", "true");
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 45000);
  askController = controller;
  try {
    const response = await fetch("/api/ask", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, language: L() }),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error("ai");
    const data = await response.json();
    if (generation === askGeneration) renderAsk(normalizeIntent(data?.intent));
  } catch {
    if (generation === askGeneration) renderAsk({ type: "unknown" });
  } finally {
    clearTimeout(timer);
    if (generation === askGeneration) {
      askBusy = false;
      askController = null;
      submit.disabled = false;
      submit.textContent = t("ask_btn");
      $("#ask-out").removeAttribute("aria-busy");
    }
  }
}

$("#ask-go").onclick = askQuestion;
$("#ask-q").addEventListener("keydown", (e) => {
  if (e.key === "Enter") askQuestion();
});
$("#ask-chips").onclick = (e) => {
  const c = e.target.closest("[data-q]");
  if (!c) return;
  $("#ask-q").value = c.dataset.q;
  askQuestion();
};

// Voice starts only after a tap, and a heard value is confirmed before use.
const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
let activeRecognition = null,
  activeVoiceInput = null,
  activeVoiceButton = null,
  activeVoiceFeedback = null,
  silenceTimer,
  voiceGeneration = 0;
function voiceNotice(feedback, messageKey, input, button, retry = false) {
  feedback.hidden = false;
  feedback.innerHTML = '<p class="voice-status" role="status">' + esc(t(messageKey)) + "</p>" +
    (retry ? '<button type="button" class="btn link" data-voice-retry>' + esc(t("voice_try_again")) + "</button>" : "");
  const again = feedback.querySelector("[data-voice-retry]");
  if (again) again.onclick = () => startVoiceRecognition(input, button, feedback);
}
function clearVoiceState() {
  clearTimeout(silenceTimer);
  silenceTimer = undefined;
  activeVoiceButton?.classList.remove("listening");
  activeVoiceButton?.setAttribute("aria-pressed", "false");
  if (activeVoiceButton) {
    const label = activeVoiceButton.querySelector(".voice-mic-label");
    if (label) label.textContent = "";
    activeVoiceButton.setAttribute("aria-label", activeVoiceInput?.id === "ask-q" ? t("mic_label") : t("voice_mic"));
  }
  activeVoiceInput = null;
  activeVoiceButton = null;
  activeVoiceFeedback = null;
  activeRecognition = null;
}
function cancelVoiceRecognition() {
  voiceGeneration++;
  const recognition = activeRecognition,
    feedback = activeVoiceFeedback;
  clearVoiceState();
  if (feedback) { feedback.hidden = true; feedback.innerHTML = ""; }
  try { recognition?.abort(); } catch (e) {}
}
function confirmVoiceInput(input, button, feedback, transcript) {
  const isAmount = !!input.closest(".money") || input.inputMode === "decimal";
  const amount = isAmount ? parseSpokenAmount(transcript, L() === "ml" ? "ml-IN" : "en-IN") : null;
  if (isAmount && (amount === null || amount <= 0)) {
    voiceNotice(feedback, "voice_no_amount", input, button, true);
    return;
  }
  const heard = isAmount
    ? t("voice_heard", { a: rs(amount) })
    : t("voice_heard_text", { a: transcript });
  feedback.hidden = false;
  feedback.innerHTML = '<p class="voice-status" role="status">' + esc(heard) +
    '</p><div class="row voice-actions"><button type="button" class="btn sun" data-voice-use>' +
    esc(t("voice_use")) + '</button><button type="button" class="btn" data-voice-retry>' +
    esc(t("voice_try_again")) + "</button></div>";
  feedback.querySelector("[data-voice-use]").onclick = () => {
    input.value = isAmount ? String(amount) : transcript;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    feedback.hidden = true;
    feedback.innerHTML = "";
    input.focus();
    if (isAmount && S.ear) {
      SAY.voiceInput = { en: spokenMoney(amount), ml: spokenMoney(amount, "ml") };
      speak("voiceInput", S.discreet);
    }
  };
  feedback.querySelector("[data-voice-retry]").onclick = () => startVoiceRecognition(input, button, feedback);
}
function startVoiceRecognition(input, button, feedback) {
  if (activeRecognition && activeVoiceInput === input) {
    try { activeRecognition.stop(); } catch (e) {}
    return;
  }
  if (activeRecognition) cancelVoiceRecognition();
  feedback.hidden = false;
  feedback.innerHTML = '<p class="voice-status" role="status">' + esc(t("listening")) + "</p>";
  if (!Rec) {
    voiceNotice(feedback, "voice_unavailable", input, button);
    return;
  }
  const generation = ++voiceGeneration;
  let transcript = "";
  try {
    const recognition = new Rec();
    activeRecognition = recognition;
    activeVoiceInput = input;
    activeVoiceButton = button;
    activeVoiceFeedback = feedback;
    button.classList.add("listening");
    button.setAttribute("aria-pressed", "true");
    button.setAttribute("aria-label", t("listening"));
    const label = button.querySelector(".voice-mic-label");
    if (label) label.textContent = t("listening");
    recognition.lang = L() === "ml" ? "ml-IN" : "en-IN";
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      if (generation !== voiceGeneration) return;
      transcript = Array.from(event.results || []).map((result) => result?.[0]?.transcript || "").join(" ").trim();
      clearTimeout(silenceTimer);
      silenceTimer = setTimeout(() => {
        try { recognition.stop(); } catch (e) {}
      }, 1300);
    };
    recognition.onerror = (event) => {
      if (generation !== voiceGeneration) return;
      const noSpeech = event?.error === "no-speech";
      voiceGeneration++;
      clearVoiceState();
      voiceNotice(feedback, noSpeech ? "voice_no_amount" : "voice_unavailable", input, button, noSpeech);
    };
    recognition.onend = () => {
      if (generation !== voiceGeneration) return;
      clearVoiceState();
      if (transcript) confirmVoiceInput(input, button, feedback, transcript);
      else voiceNotice(feedback, "voice_no_amount", input, button, true);
    };
    recognition.start();
  } catch (e) {
    if (generation === voiceGeneration) {
      voiceGeneration++;
      clearVoiceState();
      voiceNotice(feedback, "voice_unavailable", input, button);
    }
  }
}
function attachVoiceInput(input) {
  if (!(input instanceof HTMLInputElement) || input.dataset.voiceAttached || input.disabled ||
      ["hidden", "file", "checkbox", "radio", "button", "submit", "image"].includes(input.type) ||
      input.classList.contains("em") || input.classList.contains("emoji-input")) return;
  input.dataset.voiceAttached = "true";
  let host, button;
  if (input.id === "ask-q") {
    host = input.closest(".askbox");
    button = $("#ask-mic");
    button.hidden = false;
    button.classList.add("voice-mic");
    button.innerHTML = '<svg aria-hidden="true"><use href="#i-mic"/></svg><span class="voice-mic-label"></span>';
  } else {
    host = input.closest(".money");
    if (!host) {
      const wrapper = document.createElement("div");
      wrapper.className = "voice-field";
      const label = input.parentElement?.tagName === "LABEL" ? input.parentElement : null;
      if (label) {
        label.htmlFor = input.id;
        label.after(wrapper);
        input.remove();
      } else input.before(wrapper);
      wrapper.append(input);
      host = wrapper;
    }
    button = document.createElement("button");
    button.type = "button";
    button.className = "btn icon voice-mic";
    button.innerHTML = '<svg aria-hidden="true"><use href="#i-mic"/></svg><span class="voice-mic-label"></span>';
    button.setAttribute("aria-label", t("voice_mic"));
    host.append(button);
  }
  let feedbackAnchor = host;
  if (feedbackAnchor.nextElementSibling?.classList.contains("input-error"))
    feedbackAnchor = feedbackAnchor.nextElementSibling;
  let feedback = feedbackAnchor.nextElementSibling;
  if (!feedback?.classList.contains("voice-feedback")) {
    feedback = document.createElement("div");
    feedback.className = "voice-feedback";
    feedback.hidden = true;
    feedbackAnchor.insertAdjacentElement("afterend", feedback);
  }
  button.onclick = () => startVoiceRecognition(input, button, feedback);
  input.addEventListener("input", () => {
    if (!feedback.querySelector("[data-voice-use]")) return;
    feedback.hidden = true;
    feedback.innerHTML = "";
  });
}
function installVoiceInputs() {
  document.querySelectorAll("input").forEach(attachVoiceInput);
  const observer = new MutationObserver((records) => {
    for (const record of records)
      record.addedNodes.forEach((node) => {
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        if (node.matches?.("input")) attachVoiceInput(node);
        node.querySelectorAll?.("input").forEach(attachVoiceInput);
      });
  });
  observer.observe(document.body, { childList: true, subtree: true });
}
installVoiceInputs();

/* =========================================================
   3. CHANGE CHECK (note tray)
   ========================================================= */
let tray = []; // [{v, kind:'note'|'coin'}]
const findMoney = (v, kind) =>
  (kind === "note" ? NOTES : COINS).find((m) => m.v === v);
function tile(m, kind, mode, i) {
  // mode: 'add' (palette), 'rm' (in tray), 'show' (display only)
  const cls = kind === "note" ? "note" : "coin" + (m.bi ? " bi" : "");
  let inner =
    kind === "note"
      ? '<span class="s">₹</span><span class="d">' + m.v + "</span>"
      : "₹" + m.v;
  if (m.count > 1) inner += '<span class="quantity">' + countText(m.count) + " ×</span>";
  const style =
    'style="--c:' +
    m.c +
    ";--rot:" +
    (mode === "rm" ? ((i * 37) % 9) - 4 : 0) +
    'deg"';
  const label =
    (m.count > 1 ? m.count + " × " : "") +
    "₹" +
    m.v +
    " " +
    t(kind === "note" ? "note_w" : "coin_w");
  if (mode === "show")
    return (
      '<span class="tile ' +
      cls +
      '" ' +
      style +
      ' role="img" aria-label="' +
      label +
      '">' +
      inner +
      "</span>"
    );
  const at =
    mode === "add"
      ? 'data-add="' + kind + ":" + m.v + '"'
      : 'data-rm="' + i + '"';
  return (
    '<button class="tile ' +
    cls +
    '" ' +
    style +
    " " +
    at +
    ' aria-label="' +
    label +
    '">' +
    inner +
    "</button>"
  );
}
function breakdown(amt) {
  return makeChange(amt).map((m) => ({
    ...findMoney(m.v, m.kind),
    kind: m.kind,
    count: m.count,
  }));
}

function renderChange() {
  $("#ch-tray").innerHTML = tray.length
    ? tray
        .map((x, i) =>
          tile(
            { ...findMoney(x.v, x.kind), count: x.count || 1 },
            x.kind,
            "rm",
            i,
          ),
        )
        .join("")
    : '<span class="hint">' + esc(t("tray_empty")) + "</span>";
  const bill = num($("#ch-bill").value),
    paid = tray.reduce((s, x) => s + x.v * (x.count || 1), 0),
    out = $("#ch-out");
  $("#ch-sum").textContent = paid ? rs(paid) : "";
  inputMessage("#ch-bill", "#ch-error", bill > 0 ? "" : t("type_amount_hint"));
  if (!bill || !tray.length) {
    out.innerHTML = "";
    return;
  }
  if (paid < bill) {
    const short = bill - paid;
    const add = [
      ...NOTES.map((n) => ({ ...n, kind: "note" })),
      ...COINS.map((c) => ({ ...c, kind: "coin" })),
    ]
      .filter((m) => m.v >= short)
      .sort((a, b) => a.v - b.v)[0] || { ...NOTES[5], kind: "note" };
    SAY.change = {
      en:
        "Not enough yet. You are short by " +
        rs(short) +
        ". Add one " +
        rs(add.v) +
        " " +
        add.kind +
        ".",
      ml: T.ml.not_enough + ". " + T.ml[short > 500 ? "short_many" : "short_by"].replace("{a}", rs(short)),
    };
    out.innerHTML =
      '<div class="verdict warn"><svg><use href="#i-warn"/></svg><div><strong>' +
      esc(t("not_enough")) +
      "</strong><p>" +
      esc(t(short > 500 ? "short_many" : "short_by", { a: rs(short) })) +
      '</p><div class="plate">' +
      (short > 500
        ? breakdown(Math.ceil(short))
            .map((m) => tile(m, m.kind, "show"))
            .join("")
        : tile(add, add.kind, "show")) +
      '</div></div></div><div class="row">' +
      sayBtn("change") +
      "</div>";
    announce("change", "warn");
    return;
  }
  const back = Math.round((paid - bill) * 100) / 100;
  if (back === 0) {
    SAY.change = { en: T.en.exact, ml: T.ml.exact };
    out.innerHTML =
      '<div class="verdict ok"><svg><use href="#i-ok"/></svg><div><strong>' +
      esc(t("exact")) +
      '</strong></div></div><div class="row">' +
      sayBtn("change") +
      "</div>";
    announce("change", "ok");
    return;
  }
  const x = inAnchors(back);
  const spoken = cashSpeech(x, back);
  SAY.change = {
    en: T.en.get_back + ": " + spoken.en,
    ml: T.ml.get_back + ": " + spoken.ml,
  };
  out.innerHTML =
    '<div class="stage"><p class="kick">' +
    esc(t("get_back")) +
    "</p>" +
    '<div class="hero"><span class="n mid cash-amount">' +
    esc(rs(back)) +
    "</span></div>" +
    anchorLine(x) +
    '<div class="tiles" style="margin-top:14px">' +
    breakdown(back)
      .map((m) => tile(m, m.kind, "show"))
    .join("") +
    "</div>" +
    paiseNote(back) +
    '<p class="alt" style="margin-top:14px">' +
    esc(t("change_note")) +
    "</p>" +
    '<div class="row">' +
    sayBtn("change", "onstage") +
    "</div></div>";
  announce("change", "ok");
}
function renderPalette() {
  $("#ch-pal").innerHTML =
    "<h3>" +
    esc(t("notes")) +
    '</h3><div class="tiles">' +
    NOTES.map((n) => tile(n, "note", "add")).join("") +
    "</div>" +
    "<h3>" +
    esc(t("coins")) +
    '</h3><div class="tiles">' +
    COINS.map((c) => tile(c, "coin", "add")).join("") +
    "</div>";
}
$("#ch-pal").onclick = (e) => {
  const b = e.target.closest("[data-add]");
  if (!b) return;
  const [kind, v] = b.dataset.add.split(":");
  tray.push({ kind, v: +v });
  renderChange();
};
$("#ch-tray").onclick = (e) => {
  const b = e.target.closest("[data-rm]");
  if (!b) return;
  tray.splice(+b.dataset.rm, 1);
  renderChange();
};
$("#ch-clear").onclick = () => {
  tray = [];
  renderChange();
};
$("#ch-easy").onclick = () => {
  const bill = num($("#ch-bill").value);
  if (!bill) {
    inputMessage("#ch-bill", "#ch-error", t("type_amount_hint"));
    return;
  }
  tray = breakdown(Math.ceil(bill)).map((m) => ({
    v: m.v,
    kind: m.kind,
    count: m.count,
  }));
  renderChange();
};
$("#ch-bill").addEventListener("input", renderChange);

/* =========================================================
   4. UPI EXTRA-ZERO CHECK
   ========================================================= */
const digitsOf = (n) => rs(n);
const showDigits = (s, indices = []) => {
  let digitIndex = 0;
  return s
    .split("")
    .map((c) => {
      const highlighted = /\d/.test(c) && indices.includes(digitIndex);
      if (/\d/.test(c)) digitIndex++;
      return highlighted ? "<b>" + esc(c) + "</b>" : esc(c);
    })
    .join("");
};

function renderUpi() {
  const want = num($("#up-want").value),
    scr = num($("#up-screen").value),
    out = $("#up-out");
  inputMessage("#up-want", "#up-want-error", want > 0 ? "" : t("type_amount_hint"));
  inputMessage("#up-screen", "#up-screen-error", scr > 0 ? "" : t("type_amount_hint"));
  if (!want || !scr) {
    out.innerHTML =
      '<p class="muted" style="margin-top:14px">' +
      esc(t("fill_both")) +
      "</p>";
    return;
  }
  const w = digitsOf(want),
    s = digitsOf(scr),
    ratio = scr / want;
  const result = classifyUpi(want, scr);
  const cls = result.level,
    key = result.key,
    icon = cls === "ok" ? "i-ok" : cls === "bad" ? "i-stop" : "i-warn";
  let head,
    sub = "";
  if (key === "extra")
    sub = ratio >= 10 ? t("extra_n", { n: ratio }) : t("extra_m");
  else if (key === "missing") sub = t("missing_sub");
  else if (key === "vdiff") sub = t("vdiff_sub");
  else if (key === "more" || key === "less")
    sub = t("diff_is", {
      p: approximateAnchor(inAnchors(Math.abs(scr - want))),
    });
  head = t(key);
  const max = Math.max(want, scr);
  let xw = inAnchors(want),
    xs = inAnchors(scr, xw.a.id);
  if (xw.raw < 0.5 || xs.raw < 0.5) {
    const smaller = inAnchors(Math.min(want, scr));
    xw = inAnchors(want, smaller.a.id);
    xs = inAnchors(scr, smaller.a.id);
  }
  const intended = anchorSpeech(xw, want),
    shown = anchorSpeech(xs, scr),
    difference = Math.abs(Math.round((scr - want) * 100) / 100),
    differenceAnchor = difference ? inAnchors(difference) : null,
    differenceSpeech =
      key === "more" || key === "less"
        ? {
            en:
              T.en.diff_is
                .replace("{p}", approximateAnchor(differenceAnchor, "en")) +
              " " +
              T.en.spoken_amount.replace("{a}", spokenMoney(difference)),
            ml:
              T.ml.diff_is
                .replace("{p}", approximateAnchor(differenceAnchor, "ml")) +
              " " +
              T.ml.spoken_amount.replace(
                "{a}",
                spokenMoney(difference, "ml"),
              ),
          }
        : null;
  const mlSub = key === "extra"
    ? (ratio >= 10 ? T.ml.extra_n.replace("{n}", ratio) : T.ml.extra_m)
    : key === "missing" ? T.ml.missing_sub
    : key === "vdiff" ? T.ml.vdiff_sub
    : differenceSpeech?.ml || "";
  SAY.upi = {
    en:
      T.en[key] +
      ". " +
      T.en.i_meant +
      ": " +
      intended.en +
      " " +
      T.en.screen +
      ": " +
      shown.en +
      (differenceSpeech ? " " + differenceSpeech.en : ""),
    ml:
      T.ml[key] +
      ". " +
      (mlSub ? mlSub + " " : "") +
      T.ml.meant_anchor.replace("{p}", approximateAnchor(xw, "ml")) +
      " " + T.ml.spoken_amount.replace("{a}", spokenMoney(want, "ml")) +
      " " +
      T.ml.screen_anchor.replace("{p}", approximateAnchor(xs, "ml")) +
      " " + T.ml.spoken_amount.replace("{a}", spokenMoney(scr, "ml")) +
      " " + T.ml.upi_scope,
  };
  out.innerHTML =
    '<div class="verdict ' +
    cls +
    '"><svg><use href="#' +
    icon +
    '"/></svg><div><strong>' +
    esc(head) +
    "</strong>" +
    (sub
      ? "<p>" +
        esc(sub) +
        "</p>" +
        (key === "more" || key === "less" ? rupeeLine(difference) : "")
      : "") +
    "</div></div>" +
    '<div class="card"><h3>' +
    esc(t("side")) +
    '</h3><div class="cmp">' +
    "<span>" +
    esc(t("i_meant")) +
    '</span><div class="bar"><i style="width:' +
    (want / max) * 100 +
    '%"></i></div>' +
    "<span>" +
    esc(t("screen")) +
    '</span><div class="bar ' +
    (cls === "bad" ? "hot" : "") +
    '"><i style="width:' +
    (scr / max) * 100 +
    '%"></i></div></div>' +
    '<p class="anchor-description" style="margin-top:14px">' +
    esc(t("meant_anchor", { p: approximateAnchor(xw) })) + rupeeLine(want) + "</p>" +
    '<p class="anchor-description" style="margin-top:14px">' +
    esc(t("screen_anchor", { p: approximateAnchor(xs) })) + rupeeLine(scr) + "</p>" +
    '<div class="dg"><span class="muted">' +
    esc(t("i_meant")) +
    '</span><span class="digits">' +
    showDigits(w, result.wantZeroIndices) +
    '</span><span class="muted">' +
    esc(t("screen")) +
    '</span><span class="digits">' +
    showDigits(s, result.screenZeroIndices) +
    "</span></div>" +
    '<p class="muted upi-scope">' +
    esc(t("upi_scope")) +
    '</p><div class="row">' +
    sayBtn("upi") +
    "</div></div>";
  return cls;
}
function approximateAnchor(anchor, lang = L()) {
  const phrase = lang === "ml" ? anchor.mlShow : anchor.en;
  return anchor.raw < 0.5 ? phrase : T[lang].about_anchor.replace("{p}", phrase);
}
$("#up-go").onclick = () => announce("upi", renderUpi());
["#up-want", "#up-screen"].forEach((id) =>
  $(id).addEventListener("keydown", (e) => {
    if (e.key === "Enter") announce("upi", renderUpi());
  }),
);
["#up-want", "#up-screen"].forEach((id) =>
  $(id).addEventListener("input", () => {
    inputMessage(id, id + "-error");
    $("#up-out").innerHTML = "";
  }),
);

/* =========================================================
   5. WEEK BUDGET
   ========================================================= */
let budgetEdit = null;
function budgetHint(amount, period) {
  const weekly = weeklyBudget(amount, period);
  return period === "month" && weekly !== null
    ? t("weekly_equivalent", { a: rs(weekly) })
    : "";
}
function budgetControls() {
  const hint = budgetEdit ? budgetHint(budgetEdit.amount, budgetEdit.period) : "";
  return (
    '<button type="button" class="btn link budget-change" id="bd-change-budget" aria-expanded="' +
    !!budgetEdit +
    '" aria-controls="bd-budget-editor" data-t="change_budget">' + esc(t("change_budget")) + '</button>' +
    '<div id="bd-budget-editor" class="budget-editor"' + (budgetEdit ? "" : " hidden") + '>' +
    (budgetEdit
      ? '<label class="lab" for="bd-budget-amount">' +
        esc(t(budgetEdit.period === "month" ? "month_money" : "week_money")) +
        '</label><div class="money sm"><span>₹</span><input id="bd-budget-amount" inputmode="decimal" autocomplete="off" aria-describedby="bd-budget-hint bd-budget-error" value="' +
        esc(budgetEdit.amount) + '"></div><p id="bd-budget-hint" class="budget-hint"' +
        (hint ? "" : " hidden") + '>' + esc(hint) + '</p>' +
        '<p id="bd-budget-error" class="budget-hint budget-error" role="status">' +
        esc(budgetEdit.error ? t(budgetEdit.error) : "") + '</p><div class="row">' +
        '<button type="button" class="btn sun" id="bd-budget-save">' + esc(t("save")) + '</button>' +
        '<button type="button" class="btn onstage" id="bd-budget-cancel">' + esc(t("cancel")) + '</button></div>'
      : "") +
    '</div>'
  );
}
function closeBudgetEditor() {
  budgetEdit = null;
  renderBudget();
  $("#bd-change-budget").focus();
}
function saveBudgetEditor() {
  if (!budgetEdit) return;
  const amount = parseMoney($("#bd-budget-amount").value);
  if (amount === null || amount <= 0) {
    budgetEdit.amount = $("#bd-budget-amount").value;
    budgetEdit.error = amount === null ? "invalid_amount" : "positive_amount";
    $("#bd-budget-error").textContent = t(budgetEdit.error);
    $("#bd-budget-amount").setAttribute("aria-invalid", "true");
    return;
  }
  S.budget = amount;
  S.budgetPeriod = budgetEdit.period;
  save();
  closeBudgetEditor();
  toast(t("saved"));
}
$("#bd-out").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (button?.id === "bd-change-budget") {
    if (budgetEdit) closeBudgetEditor();
    else {
      budgetEdit = { amount: String(S.budget), period: S.budgetPeriod, error: "" };
      renderBudget();
      $("#bd-budget-amount").focus();
    }
  } else if (button?.id === "bd-budget-save") saveBudgetEditor();
  else if (button?.id === "bd-budget-cancel") closeBudgetEditor();
});
$("#bd-out").addEventListener("input", (event) => {
  if (!budgetEdit || event.target.id !== "bd-budget-amount") return;
  budgetEdit.amount = event.target.value;
  budgetEdit.error = "";
  event.target.removeAttribute("aria-invalid");
  $("#bd-budget-error").textContent = "";
  const hint = budgetHint(budgetEdit.amount, budgetEdit.period);
  $("#bd-budget-hint").textContent = hint;
  $("#bd-budget-hint").hidden = !hint;
});
$("#bd-out").addEventListener("keydown", (event) => {
  if (!budgetEdit || !event.target.closest("#bd-budget-editor")) return;
  if (event.key === "Escape") {
    event.preventDefault();
    closeBudgetEditor();
  } else if (event.key === "Enter" && event.target.id === "bd-budget-amount") {
    event.preventDefault();
    saveBudgetEditor();
  }
});
function addSpend(amt) {
  ensureWeek();
  if (parseMoney(amt) === null || amt <= 0) return;
  S.spends.push({ id: crypto.randomUUID(), amt, at: Date.now() });
  save();
  renderBudget();
  const message = t("added") + " " + leftPhrase(left()).show + ".";
  if (S.view === "budget") {
    clearTimeout(tt);
    tAct = null;
    $("#toast").classList.remove("on");
    $("#bd-status").textContent = message;
  } else toast(message);
}
function renderBudget() {
  const l = left(),
    lp = leftPhrase(l),
    a = unitAnchor(),
    x = a && l > 0 ? inAnchors(l, a.id, { remaining: true }) : null;
  if ($("#bd-status").textContent)
    $("#bd-status").textContent = t("added") + " " + lp.show + ".";
  SAY.budget = remainingSpeech(l);
  $("#bd-out").innerHTML =
    '<div class="stage" style="margin-top:6px">' +
    (x
      ? '<p class="kick">' +
        esc(t("left_this")) +
        '</p><div class="hero"><span class="n' + countClass(x.ns) + '">' +
        esc(x.ns) +
        '</span><span class="w">' +
        esc(x.word) +
        "</span></div>"
      : '<p class="kick">' +
        esc(t("wk_title")) +
        '</p><p class="hero text-only"><span class="w" style="color:var(--bad)">' +
        esc(lp.show) +
        "</span></p>") +
    remainingRupeeLine(l) +
    budgetControls() +
    (S.showRupeeAmounts ? "" : '<p class="alt">' + esc(t("starts")) + "</p>") +
    '<div class="row">' +
    sayBtn("budget", "onstage") +
    "</div></div>" +
    '<div class="card"><h3>' +
    esc(
      t("week_in", {
        x: a ? (L() === "ml" ? a.ml || a.name : plural(a).toLowerCase()) : "",
      }),
    ) +
    "</h3>" +
    budgetTiles(0) +
    "</div>";
  $("#bd-list").innerHTML = S.spends
    .slice()
    .reverse()
    .map((sp) => {
      const y = inAnchors(sp.amt);
      return (
        '<li class="sp"><span class="e">' +
        esc(y ? y.a.em : "") +
        '</span><span class="tx">' +
        esc(y ? y.show : "") +
        rupeeLine(sp.amt) +
        (S.showRupeeAmounts ? "" : "<br>") +
        '<span class="muted">' +
        new Date(sp.at).toLocaleDateString(L() === "ml" ? "ml-IN" : "en-IN", {
          weekday: "long",
        }) +
        '</span></span><button class="x" data-del="' +
        esc(sp.id) +
        '">' +
        esc(t("remove")) +
        "</button></li>"
      );
    })
    .join("");
  if (!S.spends.length)
    $("#bd-list").innerHTML =
      '<li class="sp-empty">' + esc(t("no_spends")) + "</li>";
}
$("#bd-add").onclick = () => {
  const a = parseMoney($("#bd-amt").value);
  if (a === null || a <= 0) {
    inputMessage("#bd-amt", "#bd-error", t("type_amount_hint"));
    return;
  }
  inputMessage("#bd-amt", "#bd-error");
  addSpend(a);
  $("#bd-amt").value = "";
};
$("#bd-amt").addEventListener("input", () => inputMessage("#bd-amt", "#bd-error"));
$("#bd-amt").addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    $("#bd-add").click();
  }
});
let lastDel = null;
$("#bd-list").onclick = (e) => {
  const b = e.target.closest("[data-del]");
  if (!b) return;
  const i = S.spends.findIndex((s) => s.id === b.dataset.del);
  lastDel = { ...S.spends.splice(i, 1)[0], week: S.week };
  save();
  renderBudget();
  $("#bd-status").textContent = "";
  toast(t("removed"), () => {
    if (lastDel && lastDel.week === weekKey()) {
      const { week, ...spend } = lastDel;
      S.spends.push(spend);
      S.spends.sort((a, b) => a.at - b.at);
      lastDel = null;
      save();
      renderBudget();
    }
  });
};

/* =========================================================
   6. SETUP: settings and anchors
   ========================================================= */
const hostTheme = document.documentElement.getAttribute("data-theme"); // keep whatever the viewer set, for "Phone"
function applySettings() {
  const r = document.documentElement;
  r.dataset.size = S.size;
  if (S.theme === "auto") {
    if (hostTheme) r.setAttribute("data-theme", hostTheme);
    else r.removeAttribute("data-theme");
  } else r.setAttribute("data-theme", S.theme);
  if (S.discreet && !S.ear) stopSpeech();
  S.calm ? r.setAttribute("data-calm", "") : r.removeAttribute("data-calm");
  S.discreet
    ? r.setAttribute("data-discreet", "")
    : r.removeAttribute("data-discreet");
  r.toggleAttribute("data-hide-rupee-amounts", !S.showRupeeAmounts);
  S.ear ? r.setAttribute("data-ear", "") : r.removeAttribute("data-ear");
  [
    ["#o-size", String(S.size)],
    ["#o-theme", S.theme],
    ["#o-lang", L()],
  ].forEach(([id, v]) =>
    document
      .querySelectorAll(id + " button")
      .forEach((b) => b.setAttribute("aria-pressed", b.dataset.v === v)),
  );
  [
    ["#s-calm", S.calm],
    ["#s-discreet", S.discreet],
    ["#s-ear", S.ear],
    ["#s-showRupeeAmounts", S.showRupeeAmounts],
  ].forEach(([id, v]) => $(id).setAttribute("aria-checked", !!v));
  document
    .querySelectorAll(".seg button")
    .forEach((b) => b.setAttribute("aria-pressed", b.dataset.lang === L()));
  renderVoiceSettings();
}
$("#o-size").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  S.size = +b.dataset.v;
  save();
  applySettings();
};
$("#o-theme").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  S.theme = b.dataset.v;
  save();
  applySettings();
};
$("#o-lang").onclick = (e) => {
  const b = e.target.closest("button");
  if (b) setLang(b.dataset.v);
};
["calm", "discreet", "ear", "showRupeeAmounts"].forEach(
  (k) =>
    ($("#s-" + k).onclick = () => {
      S[k] = !S[k];
      save();
      applySettings();
    }),
);

const PICKS = [
  "☕",
  "🍛",
  "🛺",
  "🚌",
  "🎬",
  "🍪",
  "🥤",
  "📱",
  "⛽",
  "🍦",
  "🧃",
  "🛒",
];
let draft;
function renderSetup() {
  $("#st-list").innerHTML = draft.anchors
    .map(
      (a, i) =>
        '<div class="anc">' +
        '<div class="f"><small>' +
        esc(t("icon")) +
        '</small><input class="em" id="st-em-' +
        i +
        '" value="' +
        esc(a.em) +
        '" maxlength="4" aria-label="' +
        esc(t("icon")) +
        '"></div>' +
        '<div class="f"><small>' +
        esc(t("thing")) +
        '</small><input id="st-name-' +
        i +
        '" value="' +
        esc(a.name) +
        '" placeholder="' + esc(t("anchor_placeholder")) + '"></div>' +
        '<div class="f"><small>' +
        esc(t("costs")) +
        '</small><input id="st-price-' +
        i +
        '" inputmode="decimal" value="' +
        (a.price || "") +
        '"></div>' +
        '<div class="picks">' +
        PICKS.map(
          (p) =>
            '<button data-pick="' +
            i +
            '" aria-label="' +
            p +
            '">' +
            p +
            "</button>",
        ).join("") +
        "</div>" +
        '<div class="f wide"><small>' +
        esc(t("plural_name")) +
        '</small><input id="st-plural-' +
        i +
        '" value="' +
        esc(a.plural || pluralize(a.name)) +
        '"></div>' +
        '<div class="f wide"><small>' +
        esc(t("ml_name")) +
        '</small><input id="st-ml-' +
        i +
        '" value="' +
        esc(a.ml || "") +
        '" placeholder="ഊണ്"></div>' +
        '<div class="foot"><button class="x" data-rma="' +
        i +
        '">' +
        esc(t("remove")) +
        "</button></div>" +
        "</div>",
    )
    .join("");
  document.querySelectorAll("#st-list .f").forEach((field) => {
    const label = field.querySelector("small"),
      input = field.querySelector("input");
    if (label && input) {
      const id = input.id + "-label";
      label.id = id;
      input.setAttribute("aria-labelledby", id);
      input.maxLength = input.classList.contains("em") ? 8 : 70;
    }
  });
  $("#st-budget").value = draft.budget;
  $("#st-budget-period").value = draft.budgetPeriod;
  renderSetupBudget();
  renderBudgetUnits();
  $("#st-add").disabled = draft.anchors.length >= 5;
}
function clearSetupError(input) {
  input.removeAttribute("aria-invalid");
  const errorId = input.id + "-error";
  document.getElementById(errorId)?.remove();
  const described = (input.getAttribute("aria-describedby") || "").split(/\s+/).filter((id) => id && id !== errorId);
  if (described.length) input.setAttribute("aria-describedby", described.join(" "));
  else input.removeAttribute("aria-describedby");
}
function setupErrorMessage(error) {
  const vars = { ...error.vars }, index = /-(\d+)$/.exec(error.id)?.[1];
  if (vars.name !== undefined && L() === "ml") {
    vars.name = draft.anchors[index]?.ml || draft.anchors[index]?.name || t("thing");
  }
  return t(error.key, vars);
}
function showSetupErrors(errors) {
  document.querySelectorAll('#v-setup [aria-invalid="true"]').forEach(clearSetupError);
  for (const error of errors) {
    const input = document.getElementById(error.id);
    if (!input) continue;
    const text = document.createElement("p"), errorId = error.id + "-error";
    text.id = errorId;
    text.className = "input-error setup-error";
    text.textContent = setupErrorMessage(error);
    input.setAttribute("aria-invalid", "true");
    input.setAttribute("aria-describedby", [input.getAttribute("aria-describedby"), errorId].filter(Boolean).join(" "));
    const host = input.closest(".f, .money") || input;
    host.insertAdjacentElement("afterend", text);
  }
  $("#st-msg").innerHTML = '<div class="dlg" role="status">' + errors.map((error) => esc(setupErrorMessage(error))).join("<br>") + '</div>';
  document.getElementById(errors[0]?.id)?.focus();
}
function renderSetupBudget() {
  const label = $('label[for="st-budget"]'),
    hint = budgetHint($("#st-budget").value, draft.budgetPeriod);
  label.dataset.t = draft.budgetPeriod === "month" ? "month_money" : "week_money";
  label.textContent = t(label.dataset.t);
  $("#st-budget-hint").textContent = hint;
  $("#st-budget-hint").hidden = !hint;
}
$("#st-budget").addEventListener("input", () => {
  clearSetupError($("#st-budget"));
  $("#st-msg").innerHTML = "";
  readSetup();
  renderSetupBudget();
});
$("#st-budget-period").addEventListener("change", () => {
  readSetup();
  renderSetupBudget();
});
$("#st-unit").addEventListener("change", () => {
  clearSetupError($("#st-unit"));
  $("#st-msg").innerHTML = "";
  readSetup();
});
function renderBudgetUnits() {
  $("#st-unit").innerHTML = draft.anchors
    .filter((a) => a.name.trim())
    .map(
      (a) =>
        '<option value="' +
        esc(a.id) +
        '"' +
        (a.id === draft.unit ? " selected" : "") +
        ">" +
        esc(a.em + " " + (L() === "ml" ? a.ml || a.name : plural(a))) +
        "</option>",
    )
    .join("");
  const select = $("#st-unit");
  select.value = draft.unit;
  if (select.selectedIndex < 0 && select.options.length)
    select.selectedIndex = 0;
}
function readSetup() {
  // copy the form back into the draft so re-rendering keeps what was typed
  draft.anchors.forEach((a, i) => {
    a.em = $("#st-em-" + i).value.trim() || "•";
    const n = $("#st-name-" + i).value.trim();
    const p = $("#st-plural-" + i).value.trim();
    a.plural =
      n !== a.name && (!p || p === pluralize(a.name)) ? pluralize(n) : p;
    a.name = n;
    a.price = num($("#st-price-" + i).value);
    a.ml = $("#st-ml-" + i).value.trim();
  });
  draft.budget = num($("#st-budget").value);
  draft.budgetPeriod = $("#st-budget-period").value === "month" ? "month" : "week";
  draft.unit = $("#st-unit").value || draft.unit;
}
$("#st-list").addEventListener("input", (event) => {
  clearSetupError(event.target);
  $("#st-msg").innerHTML = "";
  const index = /^st-name-(\d+)$/.exec(event.target.id)?.[1];
  readSetup();
  if (index !== undefined)
    $("#st-plural-" + index).value = draft.anchors[index].plural;
  renderBudgetUnits();
});
$("#st-list").onclick = (e) => {
  const p = e.target.closest("[data-pick]");
  if (p) {
    $("#st-em-" + p.dataset.pick).value = p.textContent;
    return;
  }
  const r = e.target.closest("[data-rma]");
  if (r) {
    if (draft.anchors.length <= 3) {
      toast(t("need3"));
      return;
    }
    readSetup();
    draft.anchors.splice(+r.dataset.rma, 1);
    renderSetup();
  }
};
$("#st-add").onclick = () => {
  readSetup();
  if (draft.anchors.length < 5)
    draft.anchors.push({
      id: "a" + Date.now().toString(36),
      em: "🛒",
      name: "",
      ml: "",
      price: 0,
    });
  renderSetup();
};
$("#st-save").onclick = () => {
  readSetup();
  const errors = setupErrors(draft);
  if (errors.length) {
    showSetupErrors(errors);
    return;
  }
  const clean = validateSharedSettings(draft),
    ok = draft.anchors.filter((a) => a.name && a.price > 0),
    msg = $("#st-msg");
  if (!clean) {
    msg.innerHTML = '<div class="dlg">' + esc(t("save_invalid")) + "</div>";
    return;
  }
  if (ok.length < 3) {
    msg.innerHTML = '<div class="dlg">' + esc(t("need3")) + "</div>";
    return;
  }
  if (!(draft.budget > 0)) {
    msg.innerHTML = '<div class="dlg">' + esc(t("need_budget")) + "</div>";
    return;
  }
  S.anchors = clean.anchors;
  S.budget = clean.budget;
  S.budgetPeriod = draft.budgetPeriod;
  S.unit = clean.unit;
  save();
  msg.innerHTML = "";
  toast(t("saved"));
  openSetup();
};
$("#st-reset").onclick = () => {
  $("#st-msg").innerHTML =
    '<div class="dlg">' +
    esc(t("clear_ask")) +
    '<div class="row"><button class="btn" id="st-yes">' +
    esc(t("clear_all")) +
    '</button><button class="btn" id="st-no">' +
    esc(t("keep")) +
    "</button></div></div>";
  $("#st-yes").onclick = () => {
    const keep = {
      lang: S.lang,
      size: S.size,
      theme: S.theme,
      calm: S.calm,
      discreet: S.discreet,
      ear: S.ear,
      showRupeeAmounts: S.showRupeeAmounts,
      voiceChoices: S.voiceChoices,
      view: "setup",
    };
    S = Object.assign(structuredClone(DEFAULTS), keep);
    S.week = weekKey();
    save({ replace: true });
    priceCommitted = false;
    $("#st-msg").innerHTML = "";
    go("setup");
    toast(t("back_start"));
  };
  $("#st-no").onclick = () => {
    $("#st-msg").innerHTML = "";
  };
};
function openSetup() {
  draft = structuredClone({
    anchors: S.anchors,
    budget: S.budget,
    budgetPeriod: S.budgetPeriod,
    unit: S.unit,
  });
  renderSetup();
}

/* ---------- Language: switches the whole interface and the read-aloud voice ---------- */
function setLang(l) {
  if (S.view === "setup") readSetup();
  const setupHadErrors = !!$('#st-msg .dlg[role="status"]');
  if (S.view === "budget" && budgetEdit)
    budgetEdit.amount = $("#bd-budget-amount").value;
  stopSpeech();
  cancelVoiceRecognition();
  hideSpeechFallbacks();
  const setupDraft = S.view === "setup" ? structuredClone(draft) : null;
  S.lang = l;
  save();
  applyText();
  applySettings();
  renderPalette();
  if (S.view === "ask" && lastAskIntent) renderAsk(lastAskIntent);
  go(S.view, true);
  if (setupDraft) {
    draft = setupDraft;
    renderSetup();
    if (setupHadErrors) {
      const errors = setupErrors(draft);
      if (errors.length) showSetupErrors(errors);
      else $("#st-msg").innerHTML = "";
    }
  }
  extras?.refresh();
}
document
  .querySelectorAll(".seg button")
  .forEach((b) => (b.onclick = () => setLang(b.dataset.lang)));

/* ---------- Speaker buttons (one listener for all) ---------- */
document.addEventListener("click", (e) => {
  const reveal = e.target.closest("[data-reveal-rupees]");
  if (reveal) {
    const amount = document.createElement("span");
    amount.className = "rupee-line";
    amount.textContent = reveal.dataset.revealText || "";
    reveal.replaceWith(amount);
    return;
  }
  const stop = e.target.closest("[data-speech-stop]");
  if (stop) { stopSpeech(); return; }
  const pause = e.target.closest("[data-speech-pause]");
  if (pause) { pauseReading(pause.closest(".speech-controls")); return; }
  const b = e.target.closest("[data-say], [data-say-en]");
  if (!b) return;
  speak(b.dataset.sayEn || b.dataset.say, S.discreet, b.hasAttribute("data-say-en") ? "en" : L(), b.closest(".speech-controls"));
});

/* ---------- Toast ---------- */
let tt,
  tAct = null;
function toast(msg, act) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("on");
  tAct = act || null;
  el.style.pointerEvents = act ? "auto" : "none";
  clearTimeout(tt);
  tt = setTimeout(
    () => {
      el.classList.remove("on");
      tAct = null;
      el.style.pointerEvents = "none";
    },
    act ? 5000 : 2800,
  );
}
$("#toast").onclick = () => {
  if (tAct) {
    tAct();
    tAct = null;
    $("#toast").classList.remove("on");
  }
};

/* ---------- Tabs ---------- */
const VIEWS = ["check", "ask", "change", "upi", "budget", "setup"];
function go(v, keepScroll) {
  if (v !== S.view) {
    stopSpeech();
    cancelVoiceRecognition();
  }
  if (v !== S.view) $("#bd-status").textContent = "";
  if (v !== S.view && tAct) {
    clearTimeout(tt);
    tAct = null;
    $("#toast").classList.remove("on");
    $("#toast").style.pointerEvents = "none";
  }
  if (v !== "budget" && budgetEdit) {
    budgetEdit = null;
    $("#bd-budget-editor").hidden = true;
    $("#bd-change-budget").setAttribute("aria-expanded", "false");
  }
  S.view = v;
  save();
  document
    .querySelectorAll("main section")
    .forEach((s) => (s.hidden = s.id !== "v-" + v));
  document
    .querySelectorAll("nav button")
    .forEach((b) =>
      b.dataset.v === v
        ? b.setAttribute("aria-current", "page")
        : b.removeAttribute("aria-current"),
    );
  ({
    check: renderCheck,
    ask: () => {
      if (lastAskIntent) renderAsk(lastAskIntent);
    },
    change: renderChange,
    upi: renderUpi,
    budget: renderBudget,
    setup: openSetup,
  })[v]();
  if (!keepScroll) window.scrollTo(0, 0);
}
document
  .querySelectorAll("nav button")
  .forEach((b) => (b.onclick = () => go(b.dataset.v)));

/* ---------- Open mid-use with samples so it's clear what each screen does ---------- */
$("#ck-amt").value = "480";
$("#ask-q").value = "Split ₹1,240 between 4";
$("#ch-bill").value = "180";
tray = [{ v: 200, kind: "note" }];
$("#up-want").value = "480";
$("#up-screen").value = "4800";
applyText();
applySettings();
renderPalette();
go(VIEWS.includes(S.view) ? S.view : "check");

extras = initExtras({
  t,
  lang: L,
  getState: () => S,
  toast,
  onSharedStart: () => {
    $("#up-want").value = "";
    $("#up-screen").value = "";
    go("upi");
  },
  onSharedIntended: (amount) => {
    $("#up-want").value = amount;
    $("#up-go").click();
  },
  applyShared: (settings) => {
    S.anchors = settings.anchors;
    S.budget = settings.budget;
    S.budgetPeriod = "week";
    S.unit = settings.unit;
    save();
    renderPalette();
    go(S.view);
  },
  onAmount: (context, amount) => {
    if (context === "upi") {
      $("#up-screen").value = amount;
      go("upi");
      $("#up-want").focus();
    } else if (context === "change") {
      $("#ch-bill").value = amount;
      go("change");
    } else {
      $("#ck-amt").value = amount;
      priceCommitted = false;
      go("check", true);
      revealPriceResult();
    }
  },
});
const rollover = () => {
  if (ensureWeek()) {
    priceCommitted = false;
    go(S.view, true);
    if (S.view === "ask" && lastAskIntent) renderAsk(lastAskIntent);
  }
};
setInterval(rollover, 60000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) rollover();
});
window.addEventListener("storage", (event) => {
  if (event.key !== "rv1") return;
  const incoming = readLatest();
  if (!incoming) return;
  const currentView = S.view,
    previousLanguage = L();
  S = { ...incoming, view: currentView };
  if (previousLanguage !== L()) stopSpeech();
  persistedSnapshot = structuredClone(S);
  applyText();
  applySettings();
  renderPalette();
  // Preserve an unsaved anchor editor when another tab changes spending.
  if (currentView !== "setup") go(currentView, true);
  if (previousLanguage !== L()) extras?.refresh();
});
