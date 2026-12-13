import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { Window } from "happy-dom";
import { T } from "../frontend/i18n.js";

// Lightweight DOM integration, not a real browser or layout/PWA test.
const html = (
  await readFile(new URL("../index.html", import.meta.url), "utf8")
).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, "");
const bundle = await build({
  entryPoints: ["frontend/main.js"],
  bundle: true,
  write: false,
  platform: "browser",
  format: "iife",
  loader: { ".css": "empty" },
  define: { "import.meta.env.PROD": "false" },
});
const code = bundle.outputFiles[0].text;
const tick = () => new Promise((resolve) => setTimeout(resolve, 10));
async function app(
  t,
  {
    saved,
    offline = false,
    hash = "",
    query = "",
    share = null,
    scanResult = null,
    fetchImpl = null,
    askResult = null,
    now = null,
    voices = [{ lang: "en-IN" }, { lang: "ml-IN" }],
    speechRecognition = false,
  } = {},
) {
  const window = new Window({
    url: "https://countless.example/" + query + hash,
    settings: {
      disableCSSFileLoading: true,
      disableJavaScriptFileLoading: true,
    },
  });
  const RealDate = window.Date;
  let fixedNow = now === null ? null : new RealDate(now).getTime();
  if (fixedNow !== null) {
    window.Date = class extends RealDate {
      constructor(...args) {
        super(...(args.length ? args : [fixedNow]));
      }
      static now() {
        return fixedNow;
      }
    };
  }
  const intervals = [];
  const nativeSetInterval = window.setInterval.bind(window);
  window.setInterval = (callback, delay, ...args) => {
    intervals.push(callback);
    return nativeSetInterval(callback, delay, ...args);
  };
  t.after(() => window.happyDOM.abort());
  window.structuredClone = structuredClone;
  window.TextEncoder = TextEncoder;
  window.TextDecoder = TextDecoder;
  window.document.write(html);
  window.createImageBitmap = async () => ({ width: 800, height: 600, close() {} });
  window.HTMLCanvasElement.prototype.getContext = () => ({ drawImage() {}, fillRect() {} });
  window.HTMLCanvasElement.prototype.toBlob = function (callback, type) {
    callback(new window.Blob(["synthetic JPEG"], { type }));
  };
  if (saved) window.localStorage.setItem("rv1", JSON.stringify(saved));
  const spoken = [];
  const speechTimers = new Map(), speechPauses = [];
  let speechTimerId = 0;
  const realSetTimeout = window.setTimeout.bind(window),
    realClearTimeout = window.clearTimeout.bind(window);
  window.setTimeout = (callback, delay, ...args) => {
    if (delay !== 180) return realSetTimeout(callback, delay, ...args);
    const id = --speechTimerId;
    speechPauses.push(delay);
    speechTimers.set(id, () => callback(...args));
    return id;
  };
  window.clearTimeout = (id) => {
    if (!speechTimers.delete(id)) realClearTimeout(id);
  };
  const runSpeechPauses = () => {
    const pending = [...speechTimers.values()];
    speechTimers.clear();
    pending.forEach((callback) => callback());
  };
  const finishSpeech = () => {
    const finished = new Set();
    for (let i = 0; i < 200; i++) {
      const current = spoken.at(-1);
      if (!current || finished.has(current)) return;
      finished.add(current);
      current.onend?.();
      runSpeechPauses();
    }
    throw new Error("speech did not finish");
  };
  window.SpeechSynthesisUtterance = class {
    constructor(text) {
      this.text = text;
    }
  };
  let availableVoices = voices;
  const synthesis = new window.EventTarget();
  Object.assign(synthesis, {
    getVoices: () => availableVoices,
    speak: (utterance) => spoken.push(utterance),
    cancel: () => {},
  });
  Object.defineProperty(window, "speechSynthesis", {
    configurable: true,
    value: synthesis,
  });
  const recognitionInstances = [];
  if (speechRecognition) {
    window.SpeechRecognition = class {
      constructor() { recognitionInstances.push(this); }
      start() { this.started = true; }
      stop() { this.stopped = true; this.onend?.(); }
      abort() { this.aborted = true; }
    };
  }
  const requests = [];
  window.fetch = async (url, options) => {
    requests.push({ url, options });
    if (fetchImpl) return fetchImpl(url, options);
    const result =
      url === "/api/scan" ? scanResult : url === "/api/ask" ? askResult : null;
    return {
      ok: !!result,
      status: result ? 200 : 503,
      json: async () => result || { error: "unavailable" },
    };
  };
  if (offline)
    Object.defineProperty(window.navigator, "onLine", {
      get: () => false,
      configurable: true,
    });
  const shareMessages = [], channels = [];
  if (share) {
    window.MessageChannel = class {
      constructor() {
        this.port1 = { closed: false, close() { this.closed = true; } };
        this.port2 = {
          closed: false,
          close() { this.closed = true; },
          postMessage: (data) => this.port1.onmessage?.({ data }),
        };
        channels.push(this);
      }
    };
    const worker = {
      postMessage(message, ports) {
        shareMessages.push(message);
        const data = { type: "COUNTLESS_SHARE_RECEIVED" };
        if (share.error) data.error = share.error;
        else data.file = new window.File([share.content || "synthetic shared image"], "screenshot.png", { type: share.type || "image/png" });
        queueMicrotask(() => ports[0].postMessage(data));
      },
    };
    Object.defineProperty(window.navigator, "serviceWorker", {
      configurable: true,
      value: { controller: worker, ready: Promise.resolve({ active: worker }) },
    });
  }
  window.eval(code);
  await tick();
  return {
    window,
    document: window.document,
    $: (s) => window.document.querySelector(s),
    requests,
    spoken,
    recognitions: recognitionInstances,
    speechPauses,
    runSpeechPauses,
    finishSpeech,
    shareMessages,
    setVoices: (next) => {
      availableVoices = next;
      synthesis.dispatchEvent(new window.Event("voiceschanged"));
    },
    channels,
    state: () => JSON.parse(window.localStorage.getItem("rv1")),
    setNow: (value) => {
      if (fixedNow === null) throw new Error("app clock was not configured");
      fixedNow = new RealDate(value).getTime();
    },
    runIntervals: () => intervals.forEach((callback) => callback()),
  };
}

function setRupeePreference(a, enabled) {
  a.$("#t-setup").click();
  const toggle = a.$("#s-showRupeeAmounts");
  assert.ok(toggle, "Setup exposes the rupee-amount switch");
  if ((toggle.getAttribute("aria-checked") === "true") !== enabled)
    toggle.click();
  assert.equal(toggle.getAttribute("aria-checked"), String(enabled));
}

const spokenAmounts = {
  20: "twenty", 70: "seventy", 300: "three hundred",
  350: "three hundred and fifty", 420: "four hundred and twenty",
  480: "four hundred and eighty", 500: "five hundred",
  1500: "one thousand five hundred", 4800: "four thousand eight hundred",
};
function assertAnchorBeforeMoney(text, amount, anchorPattern, fromIndex = 0) {
  const marker = `${spokenAmounts[amount] || amount} rupees`;
  const index = text.toLowerCase().indexOf(marker.toLowerCase(), fromIndex);
  assert.notEqual(index, -1, `speech should include exact "${marker}": ${text}`);
  assert.match(
    text.slice(fromIndex, index),
    anchorPattern,
    `an anchor should be spoken before ${marker}: ${text}`,
  );
  return index + marker.length;
}

function assertMoneyBeforeAnchor(text, amount, anchorPattern, fromIndex = 0) {
  const marker = `${spokenAmounts[amount] || amount} rupees`;
  const index = text.toLowerCase().indexOf(marker.toLowerCase(), fromIndex);
  assert.notEqual(index, -1, `speech should include exact "${marker}": ${text}`);
  assert.match(
    text.slice(index + marker.length),
    anchorPattern,
    `the anchor should be spoken after ${marker}: ${text}`,
  );
  return index + marker.length;
}

function say(a, selector) {
  const button = a.$(selector);
  assert.ok(button, `missing read-aloud control ${selector}`);
  const before = a.spoken.length;
  button.click();
  assert.equal(a.spoken.length, before + 1, "only the first phrase starts immediately");
  a.finishSpeech();
  return a.spoken.slice(before).map((u) => u.text).join(" ");
}

function assertBudgetEditorClosed(a) {
  const editor = a.$("#bd-budget-editor");
  assert.ok(!editor || editor.hidden, "Week budget editor should be closed");
}

test("Countless has the requested page, home-screen and manifest names without changing PWA identity", async (t) => {
  const a = await app(t);
  assert.equal(a.document.title, "Countless — Money, without the counting.");
  assert.equal(a.$('meta[name="application-name"]').content, "Countless");
  assert.equal(a.$('meta[name="apple-mobile-web-app-title"]').content, "Countless");
  assert.equal(a.$("header .word").firstChild.textContent.trim(), "Countless");
  assert.equal(a.$('[data-t="brand_line"]').textContent, "Money, without the counting.");
  assert.equal(a.$("#lang-en").textContent.trim(), "EN");
  assert.equal(a.$("#lang-en").getAttribute("aria-label"), "English");
  assert.equal(a.$("#lang-ml").textContent.trim(), "മ");
  assert.equal(a.$("#lang-ml").getAttribute("aria-label"), "Malayalam");
  const manifest = JSON.parse(await readFile(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));
  assert.equal(manifest.name, "Countless");
  assert.equal(manifest.short_name, "Countless");
  assert.equal(manifest.id, "/");
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.scope, "/");
  assert.doesNotMatch(html, /realvalue/i);
  assert.doesNotMatch(JSON.stringify(T), /realvalue/i);
});

test("Countless stays English in Malayalam, including caregiver and home-screen install copy", async (t) => {
  const a = await app(t);
  a.$("#t-setup").click();
  assert.equal(a.$("#caregiver-open").textContent, "Make a setup link");
  assert.equal(a.$("#install-card h3").textContent, "Keep Countless close");
  a.window.dispatchEvent(new a.window.Event("beforeinstallprompt", { cancelable: true }));
  assert.equal(a.$("#pwa-install").textContent, "Install Countless");
  a.$("#lang-ml").click();
  assert.equal(a.$("header .word").firstChild.textContent.trim(), "Countless");
  assert.equal(a.$('[data-t="brand_line"]').textContent, "എണ്ണാതെ തന്നെ പണം മനസ്സിലാക്കാം.");
  assert.equal(a.$('[data-t="ask_title"]').textContent, "Countless-നോട് ചോദിക്കൂ");
  assert.equal(a.$("#caregiver-open").textContent, "സെറ്റപ്പ് ലിങ്ക് ഉണ്ടാക്കൂ");
  assert.doesNotMatch(a.$("#caregiver-open").textContent, /Countless/);
  assert.equal(a.$("#install-card h3").textContent, "Countless എളുപ്പത്തിൽ തുറക്കാം");
  assert.equal(a.$("#pwa-install").textContent, "Countless ഇൻസ്റ്റാൾ ചെയ്യൂ");
});

test("Countless preserves existing rv1 budget, anchor, preference and purchase data", async (t) => {
  const original = await app(t);
  original.$("#ck-buy").click();
  setRupeePreference(original, false);
  original.$("#lang-ml").click();
  const saved = original.state();
  assert.equal(saved.spends.length, 1);
  const renamed = await app(t, { saved });
  for (const key of ["anchors", "budget", "unit", "spends", "showRupeeAmounts", "lang"])
    assert.deepEqual(renamed.state()[key], saved[key]);
  assert.equal(renamed.document.documentElement.lang, "ml");
  assert.match(renamed.$("header .word").textContent, /Countless/);
  assert.ok(renamed.document.documentElement.hasAttribute("data-hide-rupee-amounts"));
});

test("rupee-amount preference defaults on, persists explicit false, and upgrades old or malformed saves", async (t) => {
  const fresh = await app(t);
  assert.equal(fresh.state().showRupeeAmounts, true);
  assert.ok(fresh.$("#ck-out .rupee-line"));
  assert.equal(fresh.$("#s-showRupeeAmounts").getAttribute("aria-checked"), "true");
  fresh.$("#t-setup").click();
  assert.equal(
    fresh.$('#s-showRupeeAmounts').getAttribute("aria-label"),
    "Show rupee amounts",
  );
  assert.equal(
    fresh.$('#s-showRupeeAmounts').closest(".tog").querySelector("[data-t]").textContent,
    "Show rupee amounts",
  );

  fresh.$("#s-showRupeeAmounts").click();
  assert.equal(fresh.state().showRupeeAmounts, false);
  const reloadedOff = await app(t, { saved: fresh.state() });
  assert.equal(reloadedOff.state().showRupeeAmounts, false);
  assert.equal(reloadedOff.$("#s-showRupeeAmounts").getAttribute("aria-checked"), "false");
  reloadedOff.$("#s-showRupeeAmounts").click();
  assert.equal(reloadedOff.state().showRupeeAmounts, true);
  const reloadedOn = await app(t, { saved: reloadedOff.state() });
  assert.equal(reloadedOn.state().showRupeeAmounts, true);

  const oldSave = await app(t, { saved: { lang: "en" } });
  assert.equal(oldSave.state().showRupeeAmounts, true);
  for (const malformed of [null, "false", "true", 0, 1]) {
    const restored = await app(t, {
      saved: { showRupeeAmounts: malformed },
    });
    assert.equal(restored.state().showRupeeAmounts, true);
    assert.equal(typeof restored.state().showRupeeAmounts, "boolean");
    restored.$("#t-setup").click();
    restored.$("#s-calm").click();
    assert.equal(restored.state().showRupeeAmounts, true);
  }
});

test("optional rupee lines follow the preference across anchor-based result families", async (t) => {
  const a = await app(t);
  const cases = [
    ["price", () => {
      a.$("#t-check").click();
      a.$("#ck-amt").value = "480";
      a.$("#ck-go").click();
      return a.$("#ck-out");
    }],
    ["Ask price", () => {
      a.$("#t-ask").click();
      a.$("#ask-q").value = "How much is ₹480?";
      a.$("#ask-go").click();
      return a.$("#ask-out");
    }],
    ["Ask afford", () => {
      a.$("#t-ask").click();
      a.$("#ask-q").value = "Can I afford ₹480?";
      a.$("#ask-go").click();
      return a.$("#ask-out");
    }],
    ["Ask savings", () => {
      a.$("#t-ask").click();
      a.$("#ask-q").value = "Save 3000 in 6 weeks";
      a.$("#ask-go").click();
      return a.$("#ask-out");
    }],
    ["Ask comparison", () => {
      a.$("#t-ask").click();
      a.$("#ask-q").value = "Compare 350 and 420";
      a.$("#ask-go").click();
      return a.$("#ask-out");
    }],
    ["UPI", () => {
      a.$("#t-upi").click();
      a.$("#up-want").value = "480";
      a.$("#up-screen").value = "4800";
      a.$("#up-go").click();
      return a.$("#up-out");
    }],
    ["Week", () => {
      a.$("#t-budget").click();
      return a.$("#bd-out");
    }],
  ];

  for (const enabled of [false, true]) {
    setRupeePreference(a, enabled);
    for (const [name, render] of cases) {
      const root = render();
      const lines = root.querySelectorAll(".rupee-line");
      if (enabled) assert.ok(lines.length > 0, `${name} should show exact rupee lines`);
      else assert.equal(lines.length, 0, `${name} should omit rupee lines when off`);
    }
  }
});

test("exact rupee lines use Indian grouping and retain paise", async (t) => {
  const a = await app(t);
  for (const [amount, expected] of [
    ["1240", "₹1,240"],
    ["12500", "₹12,500"],
    ["100000.25", "₹1,00,000.25"],
  ]) {
    a.$("#ck-amt").value = amount;
    a.$("#ck-go").click();
    assert.equal(a.$("#ck-out .stage > .rupee-line").textContent, expected);
  }
});

test("Malayalam rupee setting is accessible and Week remaining amount stays visible", async (t) => {
  const a = await app(t);
  a.$("#lang-ml").click();
  a.$("#t-setup").click();
  assert.equal(a.$("#s-showRupeeAmounts").getAttribute("aria-label"), "രൂപ തുകകൾ കാണിക്കൂ");
  assert.equal(
    a.$('#s-showRupeeAmounts').closest(".tog").querySelector("[data-t]").textContent,
    "രൂപ തുകകൾ കാണിക്കൂ",
  );
  assert.equal(a.$("#s-showRupeeAmounts").getAttribute("aria-checked"), "true");
  a.$("#t-budget").click();
  assert.match(a.$("#bd-out .rupee-line").textContent, /₹1,500/);
  assert.match(a.$("#bd-out .rupee-line").textContent, /ആഴ്ച/);
  assert.equal(a.$("#bd-out .stage > .alt"), null);
  assert.equal(a.document.querySelectorAll("#bd-out .stage > .rupee-line").length, 1);
  assert.equal(a.$("#bd-show"), null);
});

test("Week exact amounts follow Setup preference once while anchor labels and purchase actions stay intact", async (t) => {
  const a = await app(t);
  a.$("#ck-buy").click();
  a.$("#t-budget").click();
  assert.ok(a.$("#bd-out .hero .n"));
  assert.match(a.$("#bd-out .hero .w").textContent, /lunch/i);
  assert.ok(a.$("#bd-out .rupee-line"));
  assert.equal(a.$("#bd-list .sp .rupee-line").textContent, "₹480");
  assert.equal(a.document.querySelectorAll("#bd-list .sp .rupee-line").length, 1);
  assert.match(a.$("#bd-list .sp .tx").textContent, /lunch/i);
  assert.equal(a.$("#bd-show"), null);
  assert.equal(a.$("#bd-out .stage > .alt"), null);
  assert.equal(a.$("#bd-out .stage > .rupee-line").textContent, "₹1,020 left this week");
  const savedSpends = a.state().spends.length;

  setRupeePreference(a, false);
  a.$("#t-budget").click();
  assert.ok(a.$("#bd-out .hero .n"));
  assert.match(a.$("#bd-out .hero .w").textContent, /lunch/i);
  assert.equal(a.$("#bd-out .rupee-line"), null);
  assert.equal(a.$("#bd-list .sp .rupee-line"), null);
  assert.match(a.$("#bd-list .sp .tx").textContent, /lunch/i);
  assert.equal(a.state().spends.length, savedSpends);
  assert.equal(a.$("#bd-show"), null);
  assert.equal(a.$("#bd-out .stage > .alt").textContent, "Starts again every Monday");

  a.$('[data-del]').click();
  assert.equal(a.state().spends.length, 0);
  a.$("#toast").click();
  assert.equal(a.state().spends.length, savedSpends);
  assert.ok(a.document.documentElement.hasAttribute("data-hide-rupee-amounts"));
});

test("Price and Ask price show one optional exact amount with a preference-specific kicker", async (t) => {
  const a = await app(t);
  const renderPrice = () => {
    a.$("#t-check").click();
    a.$("#ck-amt").value = "480";
    a.$("#ck-go").click();
    return a.$("#ck-out");
  };
  const renderAskPrice = () => {
    a.$("#t-ask").click();
    a.$("#ask-q").value = "How much is ₹480?";
    a.$("#ask-go").click();
    return a.$("#ask-out");
  };

  for (const render of [renderPrice, renderAskPrice]) {
    const root = render();
    assert.equal(root.querySelectorAll(".stage .rupee-line").length, 1);
    assert.equal(root.querySelector(".stage .anchor-alternative .rupee-line"), null);
    assert.equal(root.querySelector(".stage .kick").textContent, "That's about");
  }

  setRupeePreference(a, false);
  for (const render of [renderPrice, renderAskPrice]) {
    const root = render();
    assert.equal(root.querySelectorAll(".stage .rupee-line").length, 0);
    assert.equal(root.querySelector(".stage .kick").textContent, "₹480 is about");
  }
});

test("read-aloud keeps anchor-first outcomes and puts money first for Split and Change", async (t) => {
  const a = await app(t);
  setRupeePreference(a, false);

  a.$("#t-check").click();
  a.$("#ck-amt").value = "480";
  a.$("#ck-go").click();
  assert.equal(a.$("#ck-out .rupee-line"), null);
  let text = say(a, '#ck-out [data-say="check"]');
  assertAnchorBeforeMoney(text, "480", /lunch/i);
  assert.match(text, /That’s four hundred and eighty rupees\./);

  const askSpeech = (question) => {
    a.$("#t-ask").click();
    a.$("#ask-q").value = question;
    a.$("#ask-go").click();
    assert.equal(a.$("#ask-out .rupee-line"), null);
    return say(a, '#ask-out [data-say="ask"]');
  };
  text = askSpeech("How much is ₹480?");
  assertAnchorBeforeMoney(text, "480", /lunch/i);
  text = askSpeech("Split ₹900 with 2 friends");
  assertMoneyBeforeAnchor(text, "300", /lunch/i);
  text = askSpeech("Can I afford ₹480?");
  assertAnchorBeforeMoney(text, "480", /lunch/i);
  text = askSpeech("Save 3000 in 6 weeks");
  assertAnchorBeforeMoney(text, "500", /lunch/i);
  text = askSpeech("Compare 350 and 420");
  let end = assertAnchorBeforeMoney(text, "350", /lunch/i);
  end = assertAnchorBeforeMoney(text, "420", /lunch/i, end);
  assertAnchorBeforeMoney(text, "70", /lunch/i, end);

  a.$("#t-upi").click();
  a.$("#up-want").value = "480";
  a.$("#up-screen").value = "4800";
  a.$("#up-go").click();
  assert.equal(a.$("#up-out .rupee-line"), null);
  text = say(a, '#up-out [data-say="upi"]');
  end = assertAnchorBeforeMoney(text, "480", /lunch/i);
  assertAnchorBeforeMoney(text, "4800", /lunch/i, end);

  a.$("#t-budget").click();
  assert.equal(a.$("#bd-out .rupee-line"), null);
  text = say(a, '#bd-out [data-say="budget"]');
  assertAnchorBeforeMoney(text, "1500", /lunch/i);

  a.$("#t-change").click();
  assert.equal(a.$("#ch-out .rupee-line"), null);
  text = say(a, '#ch-out [data-say="change"]');
  assertMoneyBeforeAnchor(text, "20", /chai/i);

  a.$("#t-check").click();
  a.$("#ck-amt").value = "100000.25";
  a.$("#ck-go").click();
  text = say(a, '#ck-out [data-say="check"]');
  assert.match(text, /That’s one lakh rupees and twenty-five paise\./);
  a.$("#ck-amt").value = "1.5";
  a.$("#ck-go").click();
  text = say(a, '#ck-out [data-say="check"]');
  assert.match(text, /That’s one rupee and fifty paise\./);
});

test("Malayalam read-aloud uses the displayed anchor, Malayalam number words and an ml voice", async (t) => {
  const mlVoice = { name: "Malayalam", lang: "ml-IN" };
  const a = await app(t, { voices: [{ lang: "en-IN" }, mlVoice] });
  a.$("#lang-ml").click();
  a.$("#ck-amt").value = "480";
  a.$("#ck-go").click();
  assert.equal(a.$("#ck-out .hero .n").textContent, "4");
  assert.equal(a.$("#ck-out .hero .w").textContent, "ഊണ്");
  const text = say(a, '#ck-out [data-say="check"]');
  assert.match(text, /നാല് ഊണ്\. അത് നാനൂറ്റി എൺപത് രൂപ\./);
  assert.doesNotMatch(text, /[0-9₹½]/);
  assert.equal(a.spoken.at(-1).lang, "ml-IN");
  assert.equal(a.spoken.at(-1).voice, mlVoice);
  assert.equal(a.spoken.at(-1).rate, 0.9);
  assert.equal(a.spoken.at(-1).pitch, 1.0);
  assert.equal(a.requests.length, 0);
});

test("without a Malayalam voice, Read aloud stays silent and offers English only on request", async (t) => {
  const englishVoice = { name: "English India", lang: "en-IN" };
  const a = await app(t, { voices: [englishVoice] });
  a.$("#lang-ml").click();
  const read = a.$('#ck-out [data-say="check"]');
  const note = a.$('[data-speech-fallback="check"]');
  assert.equal(note.hidden, true);
  read.click();
  assert.equal(a.spoken.length, 0);
  assert.equal(note.hidden, false);
  assert.equal(note.querySelector('[role="status"]').textContent,
    "ഈ ഫോണിൽ മലയാളം ശബ്ദം ലഭ്യമല്ല. Settings > Text-to-speech ൽ Malayalam ചേർക്കാം.");
  assert.equal(note.querySelector("button").textContent, "Read in English");
  read.click();
  assert.equal(a.spoken.length, 0, "repeat taps must not auto-fall back");
  const fallbackText = say(a, '#ck-out [data-say-en="check"]');
  const fallbackCount = a.spoken.length;
  assert.equal(a.spoken[0].lang, "en-IN");
  assert.equal(a.spoken[0].voice, englishVoice);
  assert.match(fallbackText, /four lunches\. That’s four hundred and eighty rupees\./);
  assert.doesNotMatch(fallbackText, /[\u0D00-\u0D7F]/);
  assert.equal(a.state().lang, "ml", "fallback must not change the app language");
  a.$("#t-upi").click();
  a.$("#up-want").value = "480";
  a.$("#up-screen").value = "500";
  a.$("#up-go").click();
  a.$('#up-out [data-say="upi"]').click();
  assert.equal(a.spoken.length, fallbackCount);
  const upiFallback = say(a, '#up-out [data-say-en="upi"]');
  assert.doesNotMatch(upiFallback, /[\u0D00-\u0D7F]/);
  assert.match(upiFallback, /The difference is about/);
  a.$("#lang-en").click();
  assert.equal(a.$('[data-speech-fallback="check"]').hidden, true);
});

test("voiceschanged loads a late Malayalam voice and clears the note without speaking automatically", async (t) => {
  const a = await app(t, { voices: [] });
  a.$("#lang-ml").click();
  a.$('#ck-out [data-say="check"]').click();
  assert.equal(a.spoken.length, 0);
  assert.equal(a.$('[data-speech-fallback="check"]').hidden, false);
  a.setVoices([{ lang: "en-IN" }]);
  assert.equal(a.$('[data-speech-fallback="check"]').hidden, false);
  const lateVoice = { lang: "ml", name: "Late Android voice" };
  a.setVoices([{ lang: "en-IN" }, lateVoice]);
  assert.equal(a.spoken.length, 0);
  assert.equal(a.$('[data-speech-fallback="check"]').hidden, true);
  say(a, '#ck-out [data-say="check"]');
  assert.equal(a.spoken.at(-1).lang, "ml-IN");
  assert.equal(a.spoken.at(-1).voice, lateVoice);
  const completedCount = a.spoken.length;
  a.setVoices([{ lang: "en-IN" }]);
  a.$('#ck-out [data-say="check"]').click();
  assert.equal(a.spoken.length, completedCount, "a removed Malayalam voice must not become English speech");
  assert.equal(a.$('[data-speech-fallback="check"]').hidden, false);
});

test("all Malayalam result families speak localized words and numbers without changing displayed amounts", async (t) => {
  const a = await app(t);
  a.$("#lang-ml").click();
  const assertMalayalam = (selector) => {
    const text = say(a, selector);
    assert.equal(a.spoken.at(-1).lang, "ml-IN");
    assert.match(a.spoken.at(-1).voice.lang, /^ml/);
    assert.doesNotMatch(text, /[0-9₹½]|lunch|rupees|chai|Person|Screen/);
    assert.match(text, /[\u0D00-\u0D7F]/);
    return text;
  };
  for (const question of [
    "How much is ₹480?", "Split ₹900 with 2 friends", "Can I afford ₹480?",
    "Save 3000 in 6 weeks", "Compare 350 and 420",
  ]) {
    a.$("#t-ask").click();
    a.$("#ask-q").value = question;
    a.$("#ask-go").click();
    assertMalayalam('#ask-out [data-say="ask"]');
  }
  a.$("#t-upi").click();
  assertMalayalam('#up-out [data-say="upi"]');
  a.$("#t-budget").click();
  assert.equal(a.$("#bd-out .hero .n").textContent, "12½");
  assertMalayalam('#bd-out [data-say="budget"]');
  a.$("#t-change").click();
  assert.equal(a.$("#ch-out .hero .n").textContent, "₹20");
  const change = assertMalayalam('#ch-out [data-say="change"]');
  assert.ok(change.indexOf("ഇരുപത് രൂപ") < change.indexOf("ചായ"));
  a.$("#ch-clear").click();
  a.$("#ch-bill").value = "180.25";
  a.$("#ch-bill").dispatchEvent(new a.window.Event("input", { bubbles: true }));
  a.$('[data-add="note:100"]').click();
  assert.match(assertMalayalam('#ch-out [data-say="change"]'), /പൈസ/);
  assert.equal(a.requests.length, 0);
});

test("Malayalam speech keeps exact paise and remaining amounts even when optional rupee lines are off", async (t) => {
  const a = await app(t);
  setRupeePreference(a, false);
  a.$("#lang-ml").click();
  a.$("#t-check").click();
  a.$("#ck-amt").value = "480.25";
  a.$("#ck-go").click();
  const text = say(a, '#ck-out [data-say="check"]');
  assert.match(text, /നാനൂറ്റി എൺപത് രൂപ.*ഇരുപത്തിയഞ്ച് പൈസ/);
  assert.doesNotMatch(text, /[0-9₹½]/);
  assert.equal(a.$("#ck-out .rupee-line"), null);
  a.$("#ck-amt").value = "1.50";
  a.$("#ck-go").click();
  assert.match(say(a, '#ck-out [data-say="check"]'), /ഒരു രൂപ അമ്പത് പൈസ/);
  a.$("#ck-amt").value = "0.01";
  a.$("#ck-go").click();
  assert.match(say(a, '#ck-out [data-say="check"]'), /ഒരു പൈസ/);
  a.$("#t-budget").click();
  assert.match(say(a, '#bd-out [data-say="budget"]'), /ആയിരത്തി അഞ്ഞൂറ് രൂപ/);
});

test("Malayalam speech errors offer fallback but never silently switch to English", async (t) => {
  const a = await app(t);
  a.$("#lang-ml").click();
  a.$('#ck-out [data-say="check"]').click();
  a.spoken.at(-1).onerror({ error: "language-unavailable" });
  assert.equal(a.spoken.length, 1);
  assert.equal(a.$('[data-speech-fallback="check"]').hidden, false);
});

test("missing browser speech support leaves Malayalam silent with an explanation", async (t) => {
  const a = await app(t);
  delete a.window.speechSynthesis;
  a.$("#lang-ml").click();
  a.$('#ck-out [data-say="check"]').click();
  assert.equal(a.spoken.length, 0);
  assert.equal(a.$('[data-speech-fallback="check"]').hidden, false);
  a.$('#ck-out [data-say-en="check"]').click();
  assert.equal(a.spoken.length, 0);
  assert.equal(a.$("#toast").textContent, T.ml.no_tts);
});

test("Malayalam voice and explicit English fallback both respect discreet mode's earphone guard", async (t) => {
  const a = await app(t, { voices: [{ lang: "en-IN" }] });
  a.$("#lang-ml").click();
  a.$("#t-setup").click();
  a.$("#s-discreet").click();
  a.$("#t-check").click();
  a.$('#ck-out [data-say="check"]').click();
  assert.equal(a.spoken.length, 0);
  assert.equal(a.$('[data-speech-fallback="check"]').hidden, false);
  a.$('#ck-out [data-say-en="check"]').click();
  assert.equal(a.spoken.at(-1).lang, "en-IN");
  assert.equal(a.spoken.at(-1).volume, 0.35);
  a.$("#t-setup").click();
  const beforeNavigation = a.spoken.length;
  a.$("#s-ear").click();
  a.$("#t-check").click();
  assert.equal(a.spoken.length, beforeNavigation, "changing screens must not start automatic speech");
  a.$('#ck-out [data-say="check"]').click();
  assert.equal(a.spoken.length, beforeNavigation, "a missing Malayalam voice stays silent");
  a.$('#ck-out [data-say-en="check"]').click();
  assert.equal(a.spoken.at(-1).lang, "en-IN", "English fallback still requires a separate tap");
  assert.equal(a.spoken.at(-1).volume, 0.35);
});

test("automatic Read aloud chooses a quality Indian voice and speaks separate calm phrases", async (t) => {
  const best = { name: "Indian Neural", lang: "en-IN", voiceURI: "en-neural" };
  const a = await app(t, { voices: [
    { name: "Default", lang: "en-IN" }, { name: "Natural US", lang: "en-US" },
    { name: "Google English", lang: "en-IN" }, best,
    { name: "Malayalam Premium", lang: "ml-IN" },
  ] });
  a.$('#ck-out [data-say="check"]').click();
  assert.equal(a.spoken.length, 1);
  assert.equal(a.spoken[0].text, "four lunches.");
  assert.equal(a.spoken[0].voice, best);
  assert.equal(a.spoken[0].rate, 0.9);
  assert.equal(a.spoken[0].pitch, 1.0);
  a.spoken[0].onend();
  assert.equal(a.spoken.length, 1, "the next sentence must wait for the short pause");
  assert.deepEqual(a.speechPauses, [180]);
  a.runSpeechPauses();
  assert.equal(a.spoken.length, 2);
  assert.equal(a.spoken[1].text, "That’s four hundred and eighty rupees.");
  a.finishSpeech();
  assert.ok(a.spoken.every((u) => u.voice === best && u.rate === 0.9 && u.pitch === 1.0));
  assert.ok(a.spoken.every((u) => !/[0-9₹]/.test(u.text)));
  assert.equal(a.$("#ck-out .hero .n").textContent, "4");
  assert.equal(a.requests.length, 0);
});

test("Setup offers a short language-specific voice list, saves each choice and restores it on reload", async (t) => {
  const enBest = { name: "English Natural", lang: "en-IN", voiceURI: "en-best" },
    enChosen = { name: "English Ordinary", lang: "en-IN", voiceURI: "en-chosen" },
    mlBest = { name: "Malayalam Neural", lang: "ml-IN", voiceURI: "ml-best" },
    mlChosen = { name: "Malayalam Google", lang: "ml-IN", voiceURI: "ml-chosen" },
    voices = [enBest, enChosen, mlBest, mlChosen, { name: "Hindi Natural", lang: "hi-IN" }];
  const a = await app(t, { voices });
  a.$("#t-setup").click();
  assert.equal(a.$('label[for="st-voice"]').textContent, "Voice");
  assert.equal(a.$("#st-voice-test").textContent, "Test voice");
  assert.equal(a.$("#st-voice").options.length, 3);
  assert.doesNotMatch(a.$("#st-voice").textContent, /Malayalam|Hindi/);
  a.$("#st-budget").value = "1800";
  const chosen = [...a.$("#st-voice").options].find((o) => o.textContent.includes("Ordinary")).value;
  a.$("#st-voice").value = chosen;
  a.$("#st-voice").dispatchEvent(new a.window.Event("change", { bubbles: true }));
  assert.equal(a.state().voiceChoices.en, chosen);
  assert.equal(a.state().budget, 1500, "voice preferences must not save an unsaved budget");
  assert.equal(a.$("#st-budget").value, "1800");
  assert.match(say(a, "#st-voice-test"), /four hundred and eighty rupees/);
  assert.equal(a.spoken.at(-1).voice, enChosen);
  a.$("#lang-ml").click();
  assert.equal(a.$('label[for="st-voice"]').textContent, "ശബ്ദം");
  assert.equal(a.$("#st-voice-test").textContent, "ശബ്ദം കേട്ടുനോക്കൂ");
  assert.doesNotMatch(a.$("#st-voice").textContent, /English|Hindi/);
  const chosenMl = [...a.$("#st-voice").options].find((o) => o.textContent.includes("Google")).value;
  a.$("#st-voice").value = chosenMl;
  a.$("#st-voice").dispatchEvent(new a.window.Event("change", { bubbles: true }));
  assert.match(say(a, "#st-voice-test"), /നാനൂറ്റി എൺപത് രൂപ/);
  assert.equal(a.spoken.at(-1).voice, mlChosen);
  assert.equal(a.spoken.at(-1).lang, "ml-IN");
  assert.equal(a.state().voiceChoices.en, chosen);
  assert.equal(a.state().voiceChoices.ml, chosenMl);
  assert.equal(a.$("#st-budget").value, "1800");
  const restored = await app(t, { voices, saved: a.state() });
  restored.$("#t-setup").click();
  assert.equal(restored.$("#st-voice").value, chosenMl);
  restored.$("#lang-en").click();
  assert.equal(restored.$("#st-voice").value, chosen);
  restored.$("#t-check").click();
  say(restored, '#ck-out [data-say="check"]');
  assert.equal(restored.spoken.at(-1).voice, enChosen);
});

test("voice lists update on voiceschanged without erasing drafts or an unavailable saved choice", async (t) => {
  const preferred = { name: "Premium choice", lang: "en-IN", voiceURI: "preferred" },
    basic = { name: "Basic", lang: "en-IN", voiceURI: "basic" };
  const a = await app(t, { voices: [preferred, basic] });
  a.$("#t-setup").click();
  const key = [...a.$("#st-voice").options].find((o) => o.textContent.includes("Premium")).value;
  a.$("#st-voice").value = key;
  a.$("#st-voice").dispatchEvent(new a.window.Event("change"));
  a.$("#st-budget").value = "8888";
  a.setVoices([basic]);
  assert.equal(a.$("#st-budget").value, "8888");
  assert.equal(a.$("#st-voice").value, "");
  assert.equal(a.state().voiceChoices.en, key);
  say(a, "#st-voice-test");
  assert.equal(a.spoken.at(-1).voice, basic);
  a.setVoices([basic, preferred]);
  assert.equal(a.$("#st-voice").value, key);
  assert.equal(a.$("#st-budget").value, "8888");
  say(a, "#st-voice-test");
  assert.equal(a.spoken.at(-1).voice, preferred);
  a.$("#st-voice").value = "";
  a.$("#st-voice").dispatchEvent(new a.window.Event("change"));
  assert.equal(a.state().voiceChoices.en, "");
  assert.equal(a.state().budget, 1500);
});

test("the short voice list retains an explicit lower-ranked choice and safely displays voice names", async (t) => {
  const voices = Array.from({ length: 12 }, (_, i) => ({
    name: `Voice ${i}`, lang: "en-IN", voiceURI: `voice-${i}`,
  }));
  const a = await app(t, { voices: [voices[11]] });
  a.$("#t-setup").click();
  a.$("#st-voice").value = a.$("#st-voice").options[1].value;
  a.$("#st-voice").dispatchEvent(new a.window.Event("change"));
  const saved = a.state().voiceChoices.en;
  a.setVoices([...voices, { name: 'Natural <img src=x onerror="alert(1)">', lang: "en-IN" }]);
  assert.equal(a.$("#st-voice").options.length, 7);
  assert.equal(a.$("#st-voice").value, saved);
  assert.equal(a.$("#st-voice img"), null);
  assert.match(a.$("#st-voice").textContent, /<img/);
});

test("Test voice preserves the explicit missing-Malayalam fallback and handles late voices", async (t) => {
  const a = await app(t, { voices: [] });
  a.$("#t-setup").click();
  a.$("#lang-ml").click();
  assert.equal(a.$("#st-voice").disabled, true);
  a.$("#st-voice-test").click();
  assert.equal(a.spoken.length, 0);
  assert.equal(a.$('[data-speech-fallback="voice-test"]').hidden, false);
  assert.equal(a.$('[data-speech-fallback="voice-test"] p').textContent, T.ml.no_voice_ml);
  say(a, '[data-speech-fallback="voice-test"] [data-say-en]');
  assert.equal(a.spoken.at(-1).lang, "en-IN");
  assert.equal(a.state().lang, "ml");
  const ml = { name: "Google Malayalam", lang: "ml-IN" };
  a.setVoices([ml]);
  assert.equal(a.$("#st-voice").disabled, false);
  assert.equal(a.$('[data-speech-fallback="voice-test"]').hidden, true);
  say(a, "#st-voice-test");
  assert.equal(a.spoken.at(-1).voice, ml);
});

test("starting a new reading or changing language cancels pending phrase pauses", async (t) => {
  const a = await app(t);
  a.$('#ck-out [data-say="check"]').click();
  const first = a.spoken[0];
  first.onend();
  assert.equal(a.spoken.length, 1);
  a.$('#ck-out [data-say="check"]').click();
  assert.equal(a.spoken.length, 2);
  a.runSpeechPauses();
  assert.equal(a.spoken.length, 2, "the previous reading's paused phrase must be discarded");
  a.spoken.at(-1).onend();
  a.$("#lang-ml").click();
  a.runSpeechPauses();
  first.onend();
  a.runSpeechPauses();
  assert.equal(a.spoken.length, 2, "old voice callbacks must not restart after a language change");
  say(a, '#ck-out [data-say="check"]');
  assert.equal(a.spoken.at(-1).lang, "ml-IN");
});

test("Test voice and paused sentences respect discreet mode when earphones are turned off", async (t) => {
  const a = await app(t);
  a.$("#t-setup").click();
  a.$("#s-discreet").click();
  assert.equal(a.$("#st-voice-test").disabled, false);
  a.$("#st-voice-test").click();
  assert.equal(a.spoken.length, 1, "Test voice is an explicit user tap");
  assert.equal(a.spoken.at(-1).volume, 0.35);
  a.finishSpeech();
  const beforeToggle = a.spoken.length;
  a.$("#s-ear").click();
  assert.equal(a.spoken.length, beforeToggle, "changing the earphone setting never starts speech");
  a.$("#st-voice-test").click();
  assert.equal(a.spoken.at(-1).volume, 0.35);
  a.finishSpeech();
  assert.equal(a.$("#st-voice-test").disabled, false);
});

test("invalid saved voice preferences upgrade safely without changing existing personal data", async (t) => {
  for (const value of [null, "bad", { en: 4, ml: null }, { en: "x".repeat(1001) }]) {
    const a = await app(t, { saved: { voiceChoices: value, budget: 1600 } });
    assert.deepEqual(a.state().voiceChoices, { en: "", ml: "" });
    assert.equal(a.state().budget, 1600);
  }
});

test("initial Price shows four lunch tiles and fractional budget impact, not sample purchases", async (t) => {
  const a = await app(t);
  assert.equal(a.$("#ck-out .hero .n").textContent, "4");
  assert.equal(a.$("#ck-out .hero .w").textContent, "lunches");
  assert.equal(a.document.querySelectorAll("#ck-out .frame .t").length, 4);
  assert.equal(a.document.querySelectorAll("#ck-out .bframe .bt").length, 13);
  assert.equal(a.state().spends.length, 0);
  assert.equal(a.requests.length, 0);
});

test("price purchase is added once; Week removal can be undone", async (t) => {
  const a = await app(t);
  a.$("#ck-buy").click();
  a.$("#ck-buy").click();
  assert.equal(a.state().spends.length, 1);
  assert.equal(a.state().spends[0].amt, 480);
  a.$("#t-budget").click();
  assert.equal(a.$("#bd-out .hero .n").textContent, "8½");
  a.$("[data-del]").click();
  assert.equal(a.state().spends.length, 0);
  a.$("#toast").click();
  assert.equal(a.state().spends.length, 1);
});

test("Week Enter adds a purchase, and changing tabs dismisses an undo notice", async (t) => {
  const a = await app(t);
  a.$("#t-budget").click();
  a.$("#bd-amt").value = "120";
  const enter = new a.window.KeyboardEvent("keydown", {
    key: "Enter",
    bubbles: true,
    cancelable: true,
  });
  a.$("#bd-amt").dispatchEvent(enter);
  assert.equal(enter.defaultPrevented, true);
  assert.equal(a.state().spends.length, 1);
  assert.equal(a.state().spends[0].amt, 120);
  assert.equal(a.$("#bd-amt").value, "");

  a.$("[data-del]").click();
  assert.ok(a.$("#toast").classList.contains("on"));
  a.$("#t-check").click();
  assert.equal(a.$("#toast").classList.contains("on"), false);
  assert.equal(a.state().spends.length, 0);
});

test("Week remaining count floors to half anchors and squares agree, even above ten anchors", async (t) => {
  const a = await app(t);
  a.$("#t-budget").click();
  assert.equal(a.$("#bd-out .hero .n").textContent, "12½");
  assert.equal(a.$("#bd-out .hero .w").textContent, "lunches");
  const squares = a.document.querySelectorAll("#bd-out .bframe .bt");
  assert.equal(squares.length, 13);
  assert.match(
    squares[12].querySelector(".left").getAttribute("style"),
    /width:50%/,
  );

  const nearly = await app(t, { saved: { budget: 1499, view: "budget" } });
  assert.equal(nearly.$("#bd-out .hero .n").textContent, "12");
  assert.equal(
    nearly.document.querySelectorAll("#bd-out .bframe .bt").length,
    12,
  );
  assert.match(nearly.$("#bd-out .hero").textContent, /lunches/);
});

test("Price and afford money-left phrases never round 1499 rupees up to 12½ lunches", async (t) => {
  const a = await app(t);
  a.$("#ck-amt").value = "1";
  a.$("#ck-go").click();
  assert.match(
    a.$("#ck-out .card .big").textContent,
    /About 12 lunches left this week/,
  );
  a.$("#t-ask").click();
  a.$("#ask-q").value = "Can I afford ₹1?";
  a.$("#ask-go").click();
  assert.match(
    a.$("#ask-out .verdict p").textContent,
    /About 12 lunches left this week/,
  );
  assert.equal(a.requests.length, 0);
});

test("Setup previews a monthly budget without saving, preserves drafts across language changes, and upgrades invalid periods to week", async (t) => {
  const a = await app(t);
  assert.equal(a.state().budgetPeriod, "week");
  a.$("#t-setup").click();
  assert.equal(a.$("#st-budget-period").value, "week");
  assert.equal(a.$("#st-budget-hint").hidden, true);
  assert.equal(a.$('label[for="st-budget"]').getAttribute("data-t"), "week_money");

  a.$("#st-budget").value = "6500.01";
  a.$("#st-budget").dispatchEvent(new a.window.Event("input", { bubbles: true }));
  a.$("#st-budget-period").value = "month";
  a.$("#st-budget-period").dispatchEvent(
    new a.window.Event("change", { bubbles: true }),
  );
  assert.equal(a.$("#st-budget-hint").hidden, false);
  assert.equal(a.$("#st-budget-hint").textContent, "That's about ₹1,500 a week.");
  assert.equal(a.$('label[for="st-budget"]').getAttribute("data-t"), "month_money");
  assert.equal(a.state().budget, 1500);
  assert.equal(a.state().budgetPeriod, "week");

  a.$("#st-budget").value = "6501";
  a.$("#st-budget").dispatchEvent(new a.window.Event("input", { bubbles: true }));
  assert.equal(a.$("#st-budget-hint").textContent, "That's about ₹1,500 a week.");
  a.$("#lang-ml").click();
  assert.equal(a.$("#st-budget").value, "6501");
  assert.equal(a.$("#st-budget-period").value, "month");
  assert.equal(a.$("#st-budget-hint").textContent, T.ml.weekly_equivalent.replace("{a}", "₹1,500"));
  assert.equal(a.$('label[for="st-budget"]').getAttribute("data-t"), "month_money");
  assert.equal(
    a.$("#st-budget-period").querySelector('option[value="month"]').textContent,
    T.ml.per_month,
  );
  a.$("#st-save").click();
  assert.equal(a.state().budget, 6501);
  assert.equal(a.state().budgetPeriod, "month");

  const restored = await app(t, { saved: a.state() });
  assert.equal(restored.state().budget, 6501);
  assert.equal(restored.state().budgetPeriod, "month");
  for (const saved of [
    { budget: 900 },
    { budget: 900, budgetPeriod: "daily" },
  ]) {
    const upgraded = await app(t, { saved });
    assert.equal(upgraded.state().budgetPeriod, "week");
  }
});

test("monthly raw budget drives weekly Week, Price, affordability, and read-aloud results", async (t) => {
  const a = await app(t, {
    saved: { budget: 6500, budgetPeriod: "month", view: "budget" },
  });
  assert.equal(a.state().budget, 6500);
  assert.equal(a.state().budgetPeriod, "month");
  a.$("#t-budget").click();
  assert.equal(a.$("#bd-out .stage > .alt"), null);
  assert.match(a.$("#bd-out .rupee-line").textContent, /₹1,500 left this week/);
  assertAnchorBeforeMoney(say(a, '#bd-out [data-say="budget"]'), "1500", /lunch/i);

  a.$("#t-check").click();
  a.$("#ck-amt").value = "1";
  a.$("#ck-go").click();
  assert.match(a.$("#ck-out .card .big").textContent, /About 12 lunches left this week/);
  assert.equal(a.document.querySelectorAll("#ck-out .card .bframe .bt").length, 13);

  a.$("#t-ask").click();
  a.$("#ask-q").value = "Can I afford ₹1,501?";
  a.$("#ask-go").click();
  assert.ok(a.$("#ask-out .verdict").classList.contains("bad"));
});

test("Week inline budget editor saves atomically, rejects zero, cancels drafts, and supports Enter and Escape", async (t) => {
  const a = await app(t);
  a.$("#ck-buy").click();
  a.$("#t-budget").click();
  const open = () => {
    const button = a.$("#bd-change-budget");
    assert.ok(button);
    button.click();
    assert.equal(a.$("#bd-change-budget").getAttribute("aria-expanded"), "true");
    assert.ok(a.$("#bd-budget-editor"));
    assert.equal(a.$("#bd-budget-editor").hidden, false);
  };
  open();
  assert.equal(a.$("#bd-budget-amount").value, "1500");
  a.$("#bd-budget-amount").value = "0";
  a.$("#bd-budget-save").click();
  assert.ok(a.$("#bd-budget-error").textContent);
  assert.equal(a.state().budget, 1500);
  assert.equal(a.state().budgetPeriod, "week");
  assert.equal(a.state().spends.length, 1);

  a.$("#bd-budget-amount").value = "1800.50";
  a.$("#bd-budget-save").click();
  assert.equal(a.state().budget, 1800.5);
  assert.equal(a.state().budgetPeriod, "week");
  assert.equal(a.state().spends.length, 1);
  assertBudgetEditorClosed(a);

  open();
  a.$("#bd-budget-amount").value = "1750.25";
  a.$("#lang-ml").click();
  assert.equal(a.$("#bd-budget-amount").value, "1750.25");
  assert.equal(a.$("#bd-change-budget").getAttribute("data-t"), "change_budget");
  assert.equal(a.$("#bd-change-budget").textContent, T.ml.change_budget);
  const enter = new a.window.KeyboardEvent("keydown", {
    key: "Enter",
    bubbles: true,
    cancelable: true,
  });
  a.$("#bd-budget-amount").dispatchEvent(enter);
  assert.equal(enter.defaultPrevented, true);
  assert.equal(a.state().budget, 1750.25);
  assert.equal(a.state().budgetPeriod, "week");
  assert.equal(a.state().spends.length, 1);

  open();
  a.$("#bd-budget-amount").value = "999";
  const escape = new a.window.KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
  });
  a.$("#bd-budget-amount").dispatchEvent(escape);
  assert.equal(escape.defaultPrevented, true);
  assert.equal(a.state().budget, 1750.25);
  assert.equal(a.state().spends.length, 1);
  assertBudgetEditorClosed(a);
  a.$("#t-budget").click();
  open();
  a.$("#t-check").click();
  assertBudgetEditorClosed(a);
});

test("monthly Week editor retains its period and purchases on Save and Cancel", async (t) => {
  const a = await app(t, { saved: { budget: 6500, budgetPeriod: "month" } });
  a.$("#ck-buy").click();
  a.$("#t-budget").click();
  a.$("#bd-change-budget").click();
  assert.equal(a.$("#bd-budget-amount").value, "6500");
  assert.equal(a.$("#bd-budget-period"), null);
  a.$("#bd-budget-amount").value = "7000";
  a.$("#bd-budget-save").click();
  assert.equal(a.state().budget, 7000);
  assert.equal(a.state().budgetPeriod, "month");
  assert.equal(a.state().spends.length, 1);
  assert.equal(a.$("#bd-out .stage > .alt"), null);
  assert.equal(a.$("#bd-out .stage > .rupee-line").textContent, "₹1,135 left this week");

  a.$("#bd-change-budget").click();
  a.$("#bd-budget-amount").value = "8000";
  a.$("#bd-budget-cancel").click();
  assert.equal(a.state().budget, 7000);
  assert.equal(a.state().budgetPeriod, "month");
  assert.equal(a.state().spends.length, 1);
});

test("storage events sync the raw budget amount and period together", async (t) => {
  const a = await app(t);
  a.$("#t-budget").click();
  const external = a.state();
  external.budget = 6501;
  external.budgetPeriod = "month";
  const newValue = JSON.stringify(external);
  a.window.localStorage.setItem("rv1", newValue);
  a.window.dispatchEvent(
    new a.window.StorageEvent("storage", { key: "rv1", newValue }),
  );
  assert.equal(a.state().budget, 6501);
  assert.equal(a.state().budgetPeriod, "month");
  assert.equal(a.$("#bd-out .stage > .rupee-line").textContent, "₹1,500 left this week");
});

test("Monday rollover clears only weekly purchases and retains a monthly raw budget", async (t) => {
  const sunday = new Date(2026, 11, 13, 12);
  const a = await app(t, {
    now: sunday,
    saved: {
      budget: 6500,
      budgetPeriod: "month",
      week: "2026-12-07",
      view: "budget",
      spends: [{ id: "sunday-spend", amt: 60, at: sunday.getTime() }],
    },
  });
  assert.equal(a.state().week, "2026-12-07");
  assert.equal(a.state().spends.length, 1);
  assert.equal(a.$("#bd-out .stage > .rupee-line").textContent, "₹1,440 left this week");

  a.setNow(new Date(2026, 11, 14, 0, 1));
  a.runIntervals();
  assert.equal(a.state().week, "2026-12-14");
  assert.equal(a.state().spends.length, 0);
  assert.equal(a.state().budget, 6500);
  assert.equal(a.state().budgetPeriod, "month");
  assert.equal(a.$("#bd-out .stage > .rupee-line").textContent, "₹1,500 left this week");
});

test("photo privacy line is exact under all three Scan controls and in Setup, in both languages", async (t) => {
  const a = await app(t);
  const english =
    "Countless never saves your photos. A photo is sent to an AI only to read the amount, and only when you choose Scan or share a screenshot to Countless.";
  const malayalam =
    "Countless നിങ്ങളുടെ ഫോട്ടോകൾ ഒരിക്കലും സൂക്ഷിക്കില്ല. നിങ്ങൾ സ്കാൻ തിരഞ്ഞെടുക്കുമ്പോഴോ Countless-ലേക്ക് സ്ക്രീൻഷോട്ട് പങ്കിടുമ്പോഴോ മാത്രം, തുക വായിക്കാൻ മാത്രം ഫോട്ടോ AI-യിലേക്ക് അയക്കും.";
  const checkPlacements = (expected) => {
    for (const id of ["ck-scan", "ch-scan", "up-scan"]) {
      const line = a
        .$("#" + id)
        .nextElementSibling.querySelector('[data-t="privacy"]');
      assert.equal(line.textContent, expected);
    }
    assert.equal(a.$('#v-setup [data-t="privacy"]').textContent, expected);
  };
  checkPlacements(english);
  assert.equal(
    a.$("#up-scan span span").textContent,
    "Read the amount from a UPI screenshot",
  );
  a.$("#t-setup").click();
  assert.equal(a.$("#v-setup").hidden, false);
  checkPlacements(english);
  a.$("#lang-ml").click();
  checkPlacements(malayalam);
  assert.equal(
    a.$("#up-scan span span").textContent,
    "UPI സ്ക്രീൻഷോട്ടിൽ നിന്ന് തുക വായിക്കൂ",
  );
  assert.equal(a.requests.length, 0);
});

test("Price validation does not convert negative or malformed text into a positive purchase", async (t) => {
  const a = await app(t);
  a.$("#ck-amt").value = "-480";
  a.$("#ck-go").click();
  assert.equal(a.$("#ck-error").textContent, "Type a price above ₹0.");
  assert.equal(a.$("#ck-amt").getAttribute("aria-invalid"), "true");
  assert.equal(a.$("#ck-out").textContent, "");
  assert.equal(a.$("#ck-buy"), null);
  assert.equal(a.state().spends.length, 0);
});

test("Price results scroll the large count above tabs after Show me, an example and confirmed scan; calm mode is instant", async (t) => {
  const a = await app(t, {
    scanResult: {
      kind: "bill",
      amount: 600,
      currency: "INR",
      confidence: 0.99,
    },
  });
  const calls = [];
  a.window.scrollTo = (options) => calls.push(options);
  a.window.requestAnimationFrame = (callback) => {
    callback(0);
    return 1;
  };
  Object.defineProperty(a.window, "innerHeight", {
    value: 800,
    configurable: true,
  });
  const originalRect = a.window.HTMLElement.prototype.getBoundingClientRect;
  a.window.HTMLElement.prototype.getBoundingClientRect = function () {
    if (this.matches("#ck-out .hero .n")) return { top: 700, height: 110 };
    if (this.matches("nav > div")) return { top: 720, height: 68 };
    return originalRect.call(this);
  };

  a.$("#ck-go").click();
  assert.equal(calls.at(-1).behavior, "smooth");
  assert.ok(calls.at(-1).top > 0);
  a.$('#ck-chips [data-amt="15"]').click();
  assert.equal(calls.at(-1).behavior, "smooth");
  await submitPhoto(a);
  a.$("#photo-yes").click();
  assert.equal(calls.at(-1).behavior, "smooth");

  const calm = await app(t, { saved: { calm: true } });
  const calmCalls = [];
  calm.window.scrollTo = (options) => calmCalls.push(options);
  calm.window.requestAnimationFrame = (callback) => {
    callback(0);
    return 1;
  };
  Object.defineProperty(calm.window, "innerHeight", {
    value: 800,
    configurable: true,
  });
  const originalCalmRect =
    calm.window.HTMLElement.prototype.getBoundingClientRect;
  calm.window.HTMLElement.prototype.getBoundingClientRect = function () {
    if (this.matches("#ck-out .hero .n")) return { top: 700, height: 110 };
    if (this.matches("nav > div")) return { top: 720, height: 68 };
    return originalCalmRect.call(this);
  };
  calm.$("#ck-go").click();
  assert.equal(calmCalls[0].behavior, "instant");
});

test("Change bill 180 paid 200 renders one 20 note and editable tray", async (t) => {
  const a = await app(t);
  a.$("#t-change").click();
  assert.equal(a.$("#ch-out .hero .n.cash-amount").textContent, "₹20");
  assert.equal(a.$("#ch-out .hero .w"), null);
  assert.ok(a.$("#ch-out .stage p.anchor-line"));
  assert.equal(a.$("#ch-out .stage .rupee-line"), null);
  const notes = a.document.querySelectorAll("#ch-out .tile.note");
  assert.equal(notes.length, 1);
  assert.equal(notes[0].querySelector(".d").textContent, "20");
  a.$("#ch-clear").click();
  assert.equal(a.document.querySelectorAll("#ch-tray .tile").length, 0);
  a.$('[data-add="note:200"]').click();
  assert.match(a.$("#ch-sum").textContent, /200/);
  assert.match(a.$('[data-add="note:200"]').getAttribute("style"), /#f6b73c/);
  a.$("#ch-easy").click();
  const easyNotes = [...a.document.querySelectorAll("#ch-tray .tile.note")];
  assert.deepEqual(
    easyNotes.map((note) => note.querySelector(".d").textContent),
    ["100", "50", "20", "10"],
  );
  assert.ok(
    easyNotes.every((note) => note.getAttribute("aria-label").includes("note")),
  );
  assert.equal(a.$("#ch-sum").textContent, "₹180");
});

test("Split and Change cash amounts stay visible with exact-amounts off in discreet mode", async (t) => {
  const a = await app(t);
  setRupeePreference(a, false);
  a.$("#t-setup").click();
  a.$("#s-discreet").click();
  a.$("#t-ask").click();
  a.$("#ask-q").value = "Split ₹1,240 between 4";
  a.$("#ask-go").click();
  assert.equal(a.$("#ask-out .hero .n.cash-amount").textContent, "₹310");
  assert.ok([...a.document.querySelectorAll("#ask-out .person b.cash-amount")].every(
    (el) => el.textContent.trim() === "₹310",
  ));
  assert.equal(a.$("#ask-out .rupee-line"), null);
  assert.ok(a.document.documentElement.hasAttribute("data-discreet"));

  a.$("#t-change").click();
  assert.equal(a.$("#ch-out .hero .n.cash-amount").textContent, "₹20");
  assert.equal(a.$("#ch-out .stage .rupee-line"), null);
  assert.ok(a.$("#ch-out .stage p.anchor-line"));
});

test("UPI handles required zero examples and exact paise mismatches", async (t) => {
  const a = await app(t);
  a.$("#t-upi").click();
  for (const [want, screen, text] of [
    ["480", "4800", "extra zero"],
    ["480", "48", "zero is missing"],
    ["150", "1050", "extra zero"],
    ["480", "480", "They match"],
    ["100.10", "100.20", "little more"],
  ]) {
    a.$("#up-want").value = want;
    a.$("#up-screen").value = screen;
    a.$("#up-go").click();
    assert.match(a.$("#up-out .verdict").textContent, new RegExp(text));
  }
  assert.match(a.$("#up-out").textContent, /recipient/);
});

test("UPI uses a common smaller anchor if either amount is under half and avoids redundant about wording", async (t) => {
  const a = await app(t);
  a.$("#t-upi").click();
  a.$("#up-want").value = "480";
  a.$("#up-screen").value = "45";
  a.$("#up-go").click();
  const descriptions = [...a.document.querySelectorAll("#up-out .anchor-description")];
  assert.deepEqual(
    descriptions.map((el) => {
      const copy = el.cloneNode(true);
      copy.querySelectorAll(".rupee-line").forEach((line) => line.remove());
      return copy.textContent.trim().replace(/\s+/g, " ");
    }),
    ["I meant about 32 chais.", "The screen says about 3 chais."],
  );
  assert.ok(descriptions.every((el) => el.querySelector(".rupee-line")));
  a.$("#up-want").value = "2";
  a.$("#up-screen").value = "4";
  a.$("#up-go").click();
  assert.match(a.$("#up-out").textContent, /less than half a chai/);
  assert.doesNotMatch(
    a.$("#up-out").textContent,
    /about less than half/,
  );
});

test("offline Ask splits with two friends into three 300 shares, including per-person notes", async (t) => {
  const a = await app(t, { offline: true });
  a.$("#t-ask").click();
  a.$("#ask-q").value = "Split ₹900 with 2 friends";
  a.$("#ask-go").click();
  const people = [...a.document.querySelectorAll("#ask-out .person")];
  assert.equal(people.length, 3);
  assert.deepEqual(
    people.map((p) => p.querySelector("b.cash-amount").textContent.trim()),
    ["₹300", "₹300", "₹300"],
  );
  assert.equal(
    people.reduce(
      (sum, p) =>
        sum + Number(p.querySelector("b.cash-amount").textContent.replace(/[₹,\s]/g, "")),
      0,
    ),
    900,
  );
  assert.ok(people.every((p) => p.querySelector(".note")));
  assert.equal(a.$("#ask-out .person .rupee-line"), null);
  assert.equal(a.requests.length, 0);
  a.$("#ask-q").value = "split 1000 among three people";
  a.$("#ask-go").click();
  assert.deepEqual(
    [...a.document.querySelectorAll("#ask-out .person b.cash-amount")].map(
      (p) => p.textContent.trim(),
    ),
    ["₹334", "₹333", "₹333"],
  );
  assert.equal(
    [...a.document.querySelectorAll("#ask-out .person b.cash-amount")].reduce(
      (sum, p) => sum + Number(p.textContent.replace(/[₹,\s]/g, "")),
      0,
    ),
    1000,
  );
  assert.equal(a.$("#ask-out .stage .hero .n.cash-amount").textContent, "₹333");
  assert.equal(a.$("#ask-out .stage .hero .w"), null);
  assert.match(a.$("#ask-out .stage .alt").textContent, /doesn’t split evenly/i);
});

test("Ask example chips are answered on phone and never call AI", async (t) => {
  const a = await app(t);
  a.$("#t-ask").click();
  a.$('#ask-chips [data-q="Split ₹1,240 between 4"]').click();
  assert.deepEqual(
    [...a.document.querySelectorAll("#ask-out .person b.cash-amount")].map(
      (p) => p.textContent.trim(),
    ),
    ["₹310", "₹310", "₹310", "₹310"],
  );
  assert.equal(
    [...a.document.querySelectorAll("#ask-out .person b.cash-amount")].reduce(
      (sum, p) => sum + Number(p.textContent.replace(/[₹,\s]/g, "")),
      0,
    ),
    1240,
  );
  assert.equal(a.$("#ask-out .stage .hero .n.cash-amount").textContent, "₹310");
  assert.equal(a.$("#ask-out .stage .hero .w"), null);
  assert.match(a.$("#ask-out .stage > .anchor-line").textContent, /about/i);
  assert.equal(a.$("#ask-out .person .rupee-line"), null);
  a.$('#ask-chips [data-q="Split ₹900 with 2 friends"]').click();
  assert.deepEqual(
    [...a.document.querySelectorAll("#ask-out .person b.cash-amount")].map(
      (p) => p.textContent.trim(),
    ),
    ["₹300", "₹300", "₹300"],
  );
  assert.equal(a.requests.length, 0);

  a.$("#ask-q").value = "split ₹3 among three people";
  a.$("#ask-go").click();
  assert.match(a.$("#ask-out .stage > .anchor-line").textContent, /less than half a chai/i);
  assert.doesNotMatch(a.$("#ask-out .stage > .anchor-line").textContent, /about\s+less than half/i);
});

test("Ask calls AI only for local unknowns, accepts its valid result and sends no local history", async (t) => {
  const a = await app(t, {
    askResult: { intent: { type: "split", amount: 900, people: 3 } },
  });
  a.$("#t-ask").click();
  a.$("#ask-q").value =
    "I spent 900 with my friends, how should we share fairly?";
  a.$("#ask-go").click();
  await tick();
  assert.deepEqual(
    [...a.document.querySelectorAll("#ask-out .person b.cash-amount")].map(
      (p) => p.textContent,
    ),
    ["₹300", "₹300", "₹300"],
  );
  assert.equal(a.requests.length, 1);
  assert.equal(a.requests[0].url, "/api/ask");
  const body = JSON.parse(a.requests[0].options.body);
  assert.deepEqual(Object.keys(body).sort(), ["language", "question"]);
  assert.equal(a.$("#ask-go").disabled, false);
});

test("Ask shows not-sure for AI unknown, invalid answers and failed calls", async (t) => {
  for (const askResult of [
    { intent: { type: "unknown" } },
    { intent: { type: "split", amount: 900, people: 1 } },
    null,
  ]) {
    const a = await app(t, { askResult });
    a.$("#t-ask").click();
    a.$("#ask-q").value = "What is the population of Canada?";
    a.$("#ask-go").click();
    await tick();
    assert.match(a.$("#ask-out").textContent, /not sure what you mean/i);
    assert.equal(a.requests.length, 1);
    assert.equal(a.$("#ask-go").disabled, false);
  }
});

test("known afford, comparison and savings intents are computed locally while online", async (t) => {
  const a = await app(t);
  a.$("#t-ask").click();
  a.$("#ask-q").value = "Can I afford ₹480?";
  a.$("#ask-go").click();
  assert.match(a.$("#ask-out").textContent, /Yes, you can afford it/);
  a.$("#ask-q").value = "Compare 350 and 420";
  a.$("#ask-go").click();
  assert.match(a.$("#ask-out").textContent, /₹70/);
  a.$("#ask-q").value = "Save 3000 in 6 weeks";
  a.$("#ask-go").click();
  assert.match(a.$("#ask-out").textContent, /₹500/);
  assert.doesNotMatch(a.$("#ask-out").textContent, /last week/i);
  a.$("#ask-q").value = "Save 1000 over 6 weeks";
  a.$("#ask-go").click();
  assert.match(
    a.$("#ask-out").textContent,
    /The last week may need a little less/,
  );
  assert.equal(a.requests.length, 0);
});

test("Malayalam and accessible settings update actual result and configuration labels", async (t) => {
  const a = await app(t);
  assert.equal(
    a.$('[data-t="brand_line"]').textContent,
    "Money, without the counting.",
  );
  a.$("#lang-ml").click();
  assert.equal(a.document.documentElement.lang, "ml");
  assert.equal(
    a.$('[data-t="brand_line"]').textContent,
    "എണ്ണാതെ തന്നെ പണം മനസ്സിലാക്കാം.",
  );
  assert.equal(a.$("#ck-out .hero .w").textContent, "ഊണ്");
  assert.equal(a.$("#ck-amt").getAttribute("aria-label"), "രൂപയിലെ വില");
  a.$("#t-setup").click();
  a.$('#o-size [data-v="2"]').click();
  a.$('#o-theme [data-v="dark"]').click();
  a.$("#s-calm").click();
  a.$("#s-discreet").click();
  assert.equal(a.document.documentElement.dataset.size, "2");
  assert.equal(a.document.documentElement.dataset.theme, "dark");
  assert.ok(a.document.documentElement.hasAttribute("data-calm"));
  assert.ok(a.document.documentElement.hasAttribute("data-discreet"));
  assert.equal(a.$("#s-discreet").getAttribute("aria-checked"), "true");
  assert.ok(a.$("#st-name-0").getAttribute("aria-labelledby"));
});

test("setup requires three anchors and caregiver form never edits this phone until imported", async (t) => {
  const a = await app(t);
  a.$("#t-setup").click();
  a.$('[data-rma="3"]').click();
  a.$('[data-rma="2"]').click();
  assert.equal(a.document.querySelectorAll("#st-list .anc").length, 3);
  const before = a.state();
  a.$("#caregiver-open").click();
  assert.equal(
    a.$('label[for="cg-unit"]').textContent,
    "Count their budget in",
  );
  a.$("#cg-name-0").value = "Tea for dad";
  a.$("#cg-make").click();
  await tick();
  assert.equal(
    a.$("#share-result h4").textContent,
    "Ready for their phone",
  );
  assert.equal(
    a.$('#share-result label[for="caregiver-link"]').textContent,
    "Copy link",
  );
  assert.match(
    a.$("#share-result").textContent,
    /Anyone with this link can see these anchors and the weekly budget\./,
  );
  const link = a.$("#caregiver-link").value;
  assert.match(link, /#setup=/);
  assert.deepEqual(a.state().anchors, before.anchors);
  const data = JSON.parse(
    new TextDecoder().decode(
      Uint8Array.from(
        atob(new URL(link).hash.slice(7).replace(/-/g, "+").replace(/_/g, "/")),
        (c) => c.charCodeAt(0),
      ),
    ),
  );
  assert.deepEqual(Object.keys(data).sort(), ["anchors", "budget", "unit"]);
  assert.equal(data.anchors[0].name, "Tea for dad");
  assert.doesNotMatch(
    a.$("#share-result").textContent,
    /If using Preview|Preview ഉപയോഗിക്കുകയാണെങ്കിൽ/,
  );
});

test("caregiver budget-unit prompt uses their wording in Malayalam too", async (t) => {
  const a = await app(t);
  a.$("#t-setup").click();
  a.$("#lang-ml").click();
  a.$("#caregiver-open").click();
  assert.equal(
    a.$("#caregiver-open").textContent,
    "സെറ്റപ്പ് ലിങ്ക് ഉണ്ടാക്കൂ",
  );
  assert.doesNotMatch(a.$("#caregiver-open").textContent, /Countless/);
  assert.equal(
    a.$('label[for="cg-unit"]').textContent,
    "അവരുടെ ബജറ്റ് ഇതിൽ എണ്ണൂ",
  );
  a.$("#cg-make").click();
  await tick();
  assert.equal(
    a.$("#share-result h4").textContent,
    "അവരുടെ ഫോണിനായി തയ്യാർ",
  );
  assert.equal(
    a.$('#share-result label[for="caregiver-link"]').textContent,
    "ലിങ്ക് പകർത്തൂ",
  );
  assert.match(
    a.$("#share-result").textContent,
    /ഈ ലിങ്ക് ഉള്ള ആർക്കും ഈ സാധനങ്ങളും ആഴ്ച ബജറ്റും കാണാം\./,
  );
  assert.doesNotMatch(a.$("#share-result h4").textContent, /Countless/);
  assert.doesNotMatch(
    a.$('#share-result label[for="caregiver-link"]').textContent,
    /Countless/,
  );
});

test("invalid fragment is rejected without altering anchors", async (t) => {
  const a = await app(t, { hash: "#setup=broken" });
  assert.equal(a.$("#shared-offer").textContent, "");
  assert.equal(a.state().anchors[0].name, "Chai");
  assert.match(a.$("#toast").textContent, /not valid/);
});

test("offline photo action offers typing instead of requesting an image or AI", async (t) => {
  const a = await app(t, { offline: true });
  a.$("#ck-scan").click();
  assert.match(a.$("#photo-dialog").textContent, /needs the internet/);
  a.$("#photo-fix").value = "250";
  a.$("#photo-use").click();
  assert.equal(a.$("#ck-amt").value, "250");
  assert.equal(a.requests.length, 0);
});

test("stale tab navigation and settings preserve externally saved purchases and keep the local view", async (t) => {
  const a = await app(t);
  const external = a.state();
  external.spends.push({ id: "other-tab", amt: 120, at: Date.now() });
  external.view = "budget";
  a.window.localStorage.setItem("rv1", JSON.stringify(external));
  a.$("#t-check").click();
  assert.equal(a.state().view, "check");
  assert.equal(a.$("#v-check").hidden, false);
  assert.equal(a.state().spends[0].id, "other-tab");
  a.$("#t-setup").click();
  const newer = a.state();
  newer.spends.push({ id: "another-purchase", amt: 60, at: Date.now() + 1 });
  a.window.localStorage.setItem("rv1", JSON.stringify(newer));
  a.$('#o-size [data-v="2"]').click();
  assert.equal(a.state().size, 2);
  assert.equal(a.state().spends.length, 2);
  a.$("#t-budget").click();
  a.$('[data-del="other-tab"]').click();
  assert.deepEqual(
    a.state().spends.map((x) => x.id),
    ["another-purchase"],
  );
  a.$("#toast").click();
  assert.equal(a.state().spends.length, 2);
});

test("storage event refreshes spending while retaining an unsaved Setup editor", async (t) => {
  const a = await app(t);
  a.$("#t-setup").click();
  a.$("#st-name-0").value = "Tea for me";
  const external = a.state();
  external.spends.push({ id: "other-tab", amt: 120, at: Date.now() });
  const newValue = JSON.stringify(external);
  a.window.localStorage.setItem("rv1", newValue);
  a.window.dispatchEvent(
    new a.window.StorageEvent("storage", { key: "rv1", newValue }),
  );
  assert.equal(a.$("#st-name-0").value, "Tea for me");
  a.$("#st-save").click();
  assert.equal(a.state().anchors[0].name, "Tea for me");
  assert.equal(a.state().spends.length, 1);
});

test("confirmed reset clears purchases and restores anchors without disagreeing with the visible Setup tab", async (t) => {
  const a = await app(t);
  a.$("#ck-buy").click();
  a.$("#t-setup").click();
  a.$('#o-theme [data-v="dark"]').click();
  a.$("#st-name-0").value = "My tea";
  a.$("#st-save").click();
  a.$("#st-reset").click();
  a.$("#st-no").click();
  assert.equal(a.state().spends.length, 1);
  a.$("#st-reset").click();
  a.$("#st-yes").click();
  assert.equal(a.state().spends.length, 0);
  assert.equal(a.state().anchors[0].name, "Chai");
  assert.equal(a.state().theme, "dark");
  assert.equal(a.state().view, "setup");
  assert.equal(a.$("#v-setup").hidden, false);
  assert.equal(a.$("#t-setup").getAttribute("aria-current"), "page");
});

test("new anchors become budget-unit choices immediately and setup drafts survive a language switch", async (t) => {
  const a = await app(t);
  a.$("#t-setup").click();
  a.$("#st-add").click();
  a.$("#st-name-4").value = "Bus ride";
  a.$("#st-name-4").dispatchEvent(
    new a.window.Event("input", { bubbles: true }),
  );
  a.$("#st-price-4").value = "30";
  assert.equal(a.$("#st-plural-4").value, "Bus rides");
  assert.match(a.$("#st-unit").textContent, /Bus rides/);
  a.$("#st-unit").value = a.$("#st-unit").options[4].value;
  a.$("#lang-ml").click();
  assert.equal(a.$("#st-name-4").value, "Bus ride");
  assert.equal(a.$("#st-price-4").value, "30");
  a.$("#st-save").click();
  assert.equal(a.state().anchors.length, 5);
  assert.equal(a.state().unit, a.state().anchors[4].id);
});

test("caregiver import waits for explicit Use; Not now leaves saved settings and purchases unchanged", async (t) => {
  const a = await app(t);
  a.$("#ck-buy").click();
  const before = a.state();
  const shared = {
    anchors: structuredClone(before.anchors),
    budget: 1800,
    unit: "a2",
  };
  shared.anchors[0].name = "Family chai";
  const fragment =
    "#setup=" + Buffer.from(JSON.stringify(shared)).toString("base64url");
  a.window.location.hash = fragment;
  await tick();
  assert.ok(a.$("#shared-use"));
  assert.equal(a.state().budget, 1500);
  a.$("#shared-not").click();
  assert.deepEqual(a.state().anchors, before.anchors);
  assert.equal(a.state().spends.length, 1);
  assert.equal(a.window.location.hash, "");
  a.window.location.hash = fragment;
  await tick();
  a.$("#shared-use").click();
  assert.equal(a.state().budget, 1800);
  assert.equal(a.state().anchors[0].name, "Family chai");
  assert.equal(a.state().spends.length, 1);
});

test("monthly caregiver share carries only the derived weekly budget and imports as week", async (t) => {
  const owner = await app(t);
  owner.$("#t-setup").click();
  owner.$("#st-budget").value = "6500";
  owner.$("#st-budget-period").value = "month";
  owner.$("#st-budget-period").dispatchEvent(
    new owner.window.Event("change", { bubbles: true }),
  );
  owner.$("#st-save").click();
  assert.equal(owner.state().budget, 6500);
  assert.equal(owner.state().budgetPeriod, "month");
  owner.$("#caregiver-open").click();
  owner.$("#cg-make").click();
  await tick();
  const link = owner.$("#caregiver-link").value;
  const encoded = new URL(link).hash.slice("#setup=".length);
  const shared = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  assert.deepEqual(Object.keys(shared).sort(), ["anchors", "budget", "unit"]);
  assert.equal(shared.budget, 1500);

  const recipient = await app(t, {
    saved: { budget: 12000, budgetPeriod: "month" },
  });
  recipient.window.location.hash =
    "#setup=" + Buffer.from(JSON.stringify(shared)).toString("base64url");
  await tick();
  assert.ok(recipient.$("#shared-use"));
  recipient.$("#shared-use").click();
  assert.equal(recipient.state().budget, 1500);
  assert.equal(recipient.state().budgetPeriod, "week");
});

function dispatchPhotoChange(a, input) {
  input.dispatchEvent(new a.window.Event("change", { bubbles: true }));
}

async function waitForPhotoCompletion(a) {
  const dialog = a.$("#photo-dialog");
  for (let i = 0; i < 300; i++) {
    if (!dialog.hasAttribute("aria-busy")) return;
    await tick();
  }
  throw new Error("photo scan did not finish");
}

async function submitPhoto(
  a,
  {
    trigger = "#ck-scan",
    input = "#photo-input",
    source = input === "#photo-camera-input" ? "#photo-camera" : "#photo-choose",
  } = {},
) {
  if (trigger === "#ch-scan") a.$("#t-change").click();
  if (trigger === "#up-scan") a.$("#t-upi").click();
  a.$(trigger).click();
  a.$(source).click();
  const fileInput = a.$(input);
  Object.defineProperty(fileInput, "files", {
    configurable: true,
    value: [
      new a.window.File(["synthetic image"], "receipt.png", {
        type: "image/png",
      }),
    ],
  });
  Object.defineProperty(fileInput, "value", {
    configurable: true,
    writable: true,
    value: "C:\\fakepath\\receipt.png",
  });
  dispatchPhotoChange(a, fileInput);
  await waitForPhotoCompletion(a);
  return fileInput;
}

function selectedPhotoInput(a, selector = "#photo-input", file = null) {
  const input = a.$(selector);
  Object.defineProperty(input, "files", {
    configurable: true,
    value: [
      file || new a.window.File(["synthetic image"], "receipt.png", {
        type: "image/png",
      }),
    ],
  });
  Object.defineProperty(input, "value", {
    configurable: true,
    writable: true,
    value: "C:\\fakepath\\receipt.png",
  });
  return input;
}

function openPhotoPicker(a, { trigger = "#ck-scan", input = "#photo-input" } = {}) {
  if (trigger === "#ch-scan") a.$("#t-change").click();
  if (trigger === "#up-scan") a.$("#t-upi").click();
  const source = input === "#photo-camera-input" ? "#photo-camera" : "#photo-choose";
  a.$(input).click = () => {};
  a.$(trigger).click();
  a.$(source).click();
  return a.$(input);
}

function storedPhotoData(a) {
  const values = [];
  for (const storage of [a.window.localStorage, a.window.sessionStorage]) {
    for (let i = 0; i < storage.length; i++)
      values.push(storage.getItem(storage.key(i)));
  }
  return values.join("\n");
}

test("photo chooser inputs expose the right camera and gallery attributes and localized labels", async (t) => {
  const a = await app(t);
  const camera = a.$("#photo-camera-input");
  const gallery = a.$("#photo-input");
  assert.ok(camera);
  assert.ok(gallery);
  assert.equal(camera.getAttribute("accept"), "image/*");
  assert.equal(camera.getAttribute("capture"), "environment");
  assert.equal(gallery.getAttribute("accept"), "image/*");
  assert.equal(gallery.hasAttribute("capture"), false);
  for (const input of [camera, gallery]) {
    assert.equal(input.parentElement, a.document.body, "picker inputs stay as permanent body children");
    assert.equal(a.$("#photo-dialog").contains(input), false, "picker inputs must not be dialog descendants");
  }

  const labels = (cameraText, galleryText) => {
    assert.equal(a.$("#photo-camera").textContent.trim(), cameraText);
    assert.equal(a.$("#photo-choose").textContent.trim(), galleryText);
  };
  const disclosureAndPrivacy = (language) => {
    const text = a.$("#photo-dialog").textContent;
    assert.ok(text.includes(T[language].photo_disclosure));
    assert.ok(text.includes(T[language].privacy));
  };
  a.$("#ck-scan").click();
  labels("Take a photo", "Choose from gallery");
  disclosureAndPrivacy("en");
  a.$("#photo-cancel").click();
  a.$("#lang-ml").click();
  a.$("#ck-scan").click();
  labels("ഫോട്ടോ എടുക്കൂ", "ഗാലറിയിൽ നിന്ന് തിരഞ്ഞെടുക്കൂ");
  disclosureAndPrivacy("ml");
  assert.equal(a.requests.length, 0);
});

test("photo chooser opens the correct input from Price, Change and UPI without scanning until a file is selected", async (t) => {
  for (const trigger of ["#ck-scan", "#ch-scan", "#up-scan"]) {
    for (const [source, input] of [
      ["#photo-camera", "#photo-camera-input"],
      ["#photo-choose", "#photo-input"],
    ]) {
      const a = await app(t);
      const clicked = [];
      if (trigger === "#ch-scan") a.$("#t-change").click();
      if (trigger === "#up-scan") a.$("#t-upi").click();
      for (const selector of ["#photo-camera-input", "#photo-input"])
        a.$(selector).click = () => clicked.push(selector);
      a.$(trigger).click();
      assert.equal(a.requests.length, 0, `${trigger} must not scan on open`);
      assert.ok(a.$("#photo-camera"));
      assert.ok(a.$("#photo-choose"));
      a.$(input).click = () => {
        assert.equal(a.$("#photo-dialog").open, false, "close the dialog before opening the system picker");
        clicked.push(input);
      };
      a.$(source).click();
      assert.deepEqual(clicked, [input]);
      assert.equal(a.requests.length, 0, `${source} must not scan before selection`);
      a.$("#photo-cancel").click();
      assert.equal(a.requests.length, 0, "cancel must not scan");
    }
  }
});

test("selecting a photo immediately shows Reading, reopens a dismissed dialog, and clears the input around reading", async (t) => {
  const a = await app(t, {
    scanResult: { kind: "bill", amount: 620, currency: "INR", confidence: 0.99 },
  });
  const input = openPhotoPicker(a);
  selectedPhotoInput(a);
  const valueWrites = [], readValues = [];
  let value = "";
  Object.defineProperty(input, "value", {
    configurable: true,
    get: () => value,
    set: (next) => {
      value = next;
      valueWrites.push(next);
    },
  });
  const NativeFileReader = a.window.FileReader;
  a.window.FileReader = class extends NativeFileReader {
    readAsDataURL(file) {
      readValues.push(input.value);
      return super.readAsDataURL(file);
    }
  };
  input.value = "C:\\fakepath\\receipt.png";
  valueWrites.length = 0;
  a.$("#photo-dialog").close(); // Android may dismiss the modal while the native picker is open.
  dispatchPhotoChange(a, input);
  assert.equal(
    a.$("#photo-dialog [role=status]").textContent,
    T.en.reading_photo,
    "show progress synchronously on selection",
  );
  assert.equal(a.$("#photo-dialog").getAttribute("aria-busy"), "true");
  assert.equal(a.$("#photo-dialog").open, true, "selection must reopen a dialog dismissed by Android");
  assert.equal(input.value, "", "clear the selected path before reading the file");
  await waitForPhotoCompletion(a);
  assert.ok(readValues.length > 0, "the selected image should be read");
  assert.ok(readValues.every((seen) => seen === ""), "the input must already be cleared when reads begin");
  assert.ok(valueWrites.filter((written) => written === "").length >= 2, "clear both before reading and again after reading");
  assert.equal(input.value, "");
  assert.doesNotMatch(storedPhotoData(a), /data:image|base64|synthetic image/i);
});

test("image scan preserves EXIF orientation, aspect ratio and full frame while resizing to 2048px JPEG at 0.85", async (t) => {
  const a = await app(t, {
    scanResult: { kind: "bill", amount: 620, currency: "INR", confidence: 0.99 },
  });
  const bitmaps = [], canvasSizes = [], draws = [];
  a.window.createImageBitmap = async (file, options) => {
    bitmaps.push({ file, options });
    return { width: 4000, height: 3000, close() {} };
  };
  a.window.HTMLCanvasElement.prototype.getContext = function () {
    return { drawImage: (...args) => draws.push(args), fillRect() {} };
  };
  a.window.HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
    canvasSizes.push({ width: this.width, height: this.height, type, quality });
    callback(new a.window.Blob(["normalized jpeg"], { type }));
  };

  const input = openPhotoPicker(a);
  selectedPhotoInput(a, "#photo-input");
  dispatchPhotoChange(a, input);
  await waitForPhotoCompletion(a);
  assert.equal(bitmaps.length, 1, "decode the selected file as a bitmap");
  assert.equal(bitmaps[0].options.imageOrientation, "from-image");
  assert.deepEqual(canvasSizes, [{ width: 2048, height: 1536, type: "image/jpeg", quality: 0.85 }]);
  assert.ok(draws.length > 0, "draw the resized bitmap to the output canvas");
  assert.equal(draws[0].length, 5, "use the full-image draw overload without a crop rectangle");
  assert.deepEqual(draws[0].slice(1), [0, 0, 2048, 1536]);
  assert.equal(canvasSizes[0].width / canvasSizes[0].height, 4000 / 3000);
  const body = JSON.parse(a.requests[0].options.body);
  assert.match(body.image, /^data:image\/jpeg;base64,/);
  assert.equal(Buffer.from(body.image.split(",")[1], "base64").toString(), "normalized jpeg");
});

test("photo image processing never upscales smaller images", async (t) => {
  const a = await app(t, {
    scanResult: { kind: "bill", amount: 620, currency: "INR", confidence: 0.99 },
  });
  const sizes = [];
  a.window.createImageBitmap = async () => ({ width: 1200, height: 800, close() {} });
  a.window.HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
    sizes.push({ width: this.width, height: this.height, type, quality });
    callback(new a.window.Blob(["jpeg"], { type }));
  };
  const input = openPhotoPicker(a);
  selectedPhotoInput(a);
  dispatchPhotoChange(a, input);
  await waitForPhotoCompletion(a);
  assert.deepEqual(sizes, [{ width: 1200, height: 800, type: "image/jpeg", quality: 0.85 }]);
});

test("both photo sources send one scan request with the matching Price, Change or UPI context; Yes alone applies the amount", async (t) => {
  const cases = [
    { trigger: "#ck-scan", requestContext: "price", target: "#ck-amt", resultKind: "bill", amount: 620 },
    { trigger: "#ch-scan", requestContext: "price", target: "#ch-bill", resultKind: "bill", amount: 620 },
    { trigger: "#up-scan", requestContext: "upi", target: "#up-screen", resultKind: "upi_screen", amount: 6200 },
  ];
  for (const scan of cases) {
    for (const [source, input] of [
      ["#photo-camera", "#photo-camera-input"],
      ["#photo-choose", "#photo-input"],
    ]) {
      const a = await app(t, {
        scanResult: {
          kind: scan.resultKind,
          amount: scan.amount,
          currency: "INR",
          confidence: 0.99,
        },
      });
      const original = a.$(scan.target).value;
      const selectedInput = await submitPhoto(a, { ...scan, input, source });
      assert.equal(selectedInput.value, "", "selected input should be cleared");
      assert.equal(a.requests.length, 1);
      assert.equal(a.requests[0].url, "/api/scan");
      assert.equal(JSON.parse(a.requests[0].options.body).context, scan.requestContext);
      assert.equal(a.$(scan.target).value, original, "scan result waits for Yes");
      assert.ok(a.$("#photo-yes"));
      assert.doesNotMatch(storedPhotoData(a), /receipt\.png|synthetic image|image\/png|base64/i);
      a.$("#photo-yes").click();
      assert.equal(a.$(scan.target).value, String(scan.amount));
      if (scan.trigger === "#ch-scan") {
        assert.equal(a.state().view, "change");
        assert.equal(a.document.querySelectorAll("#ch-tray [data-rm]").length, 1, "existing tray should be preserved");
        assert.match(a.$("#ch-out").textContent, /Not enough yet/);
      }
      assert.doesNotMatch(storedPhotoData(a), /receipt\.png|synthetic image|image\/png|base64/i);
    }
  }
});

test("Fix it applies only the typed amount and Cancel leaves Price, Change and UPI targets untouched", async (t) => {
  const cases = [
    { trigger: "#ck-scan", target: "#ck-amt", resultKind: "bill", amount: 620, typed: "625" },
    { trigger: "#ch-scan", target: "#ch-bill", resultKind: "bill", amount: 620, typed: "625" },
    { trigger: "#up-scan", target: "#up-screen", resultKind: "upi_screen", amount: 6200, typed: "6250" },
  ];
  for (const scan of cases) {
    const corrected = await app(t, {
      scanResult: { kind: scan.resultKind, amount: scan.amount, currency: "INR", confidence: 0.99 },
    });
    const initial = corrected.$(scan.target).value;
    await submitPhoto(corrected, { ...scan });
    assert.equal(corrected.$(scan.target).value, initial);
    corrected.$("#photo-fix-button").click();
    corrected.$("#photo-fix").value = scan.typed;
    corrected.$("#photo-use").click();
    assert.equal(corrected.$(scan.target).value, scan.typed);
    assert.doesNotMatch(storedPhotoData(corrected), /receipt\.png|synthetic image|image\/png|base64/i);

    const cancelled = await app(t, {
      scanResult: { kind: scan.resultKind, amount: scan.amount, currency: "INR", confidence: 0.99 },
    });
    const beforeCancel = cancelled.$(scan.target).value;
    await submitPhoto(cancelled, { ...scan });
    cancelled.$("#photo-cancel").click();
    assert.equal(cancelled.$("#photo-dialog").open, false);
    assert.equal(cancelled.$(scan.target).value, beforeCancel);
    assert.doesNotMatch(storedPhotoData(cancelled), /receipt\.png|synthetic image|image\/png|base64/i);
  }
});

test("photo amount is never applied before Yes; correction uses the user's typed amount and never stores the image", async (t) => {
  const a = await app(t, {
    scanResult: {
      kind: "bill",
      amount: 600,
      currency: "INR",
      confidence: 0.99,
    },
  });
  await submitPhoto(a);
  assert.equal(a.$("#ck-amt").value, "480");
  assert.ok(a.$("#photo-yes"));
  a.$("#photo-fix-button").click();
  a.$("#photo-fix").value = "620";
  a.$("#photo-use").click();
  assert.equal(a.$("#ck-amt").value, "620");
  assert.equal(a.state().spends.length, 0);
  assert.doesNotMatch(
    JSON.stringify(a.state()),
    /image\/png|base64|synthetic image/,
  );
  assert.deepEqual(Object.keys(JSON.parse(a.requests[0].options.body)).sort(), [
    "context",
    "image",
  ]);
});

test("confirmed UPI screenshot remains a single confirmation; low-confidence bills offer a total choice before confirmation", async (t) => {
  const a = await app(t, {
    scanResult: {
      kind: "upi_screen",
      amount: 4800,
      currency: "INR",
      confidence: 0.99,
      candidates: [],
      amounts: [],
    },
  });
  await submitPhoto(a);
  assert.equal(a.state().view, "check");
  assert.equal(a.$("#photo-candidate-0"), null, "UPI must not show the bill candidate chooser");
  a.$("#photo-yes").click();
  assert.equal(a.state().view, "upi");
  assert.equal(a.$("#up-screen").value, "4800");
  const b = await app(t, {
    scanResult: {
      kind: "bill", amount: 600, final_amount: 600, currency: "INR", confidence: 0.5,
      candidates: [], amounts: [],
    },
  });
  await submitPhoto(b);
  assert.equal(b.$("#photo-yes"), null);
  assert.equal(b.$("#photo-title").textContent, T.en.photo_total_question);
  assert.equal(b.$("#photo-candidate-0").textContent.trim(), "Total₹600");
  assert.equal(b.$("#ck-amt").value, "480", "low-confidence value waits for user confirmation");
  b.$("#photo-candidate-0").click();
  assert.equal(b.$("#photo-title").textContent, "I read ₹600. Is that right?");
  assert.equal(b.$("#ck-amt").value, "480");
  b.$("#photo-yes").click();
  assert.equal(b.$("#ck-amt").value, "600");
});

test("bill photo candidate choices show the English question, preserve labels, and require Yes after selection", async (t) => {
  const a = await app(t, {
    scanResult: {
      kind: "bill", amount: null, final_amount: null, currency: "INR", confidence: 0.91,
      candidates: [{ label: "Total", amount: 620 }, { label: "Subtotal", amount: 500 }],
      amounts: [{ label: "Tax", amount: 60 }, { label: "Total", amount: 620 }],
    },
  });
  await submitPhoto(a);
  assert.equal(a.$("#photo-title").textContent, "Which one is the total?");
  assert.equal(a.$(".photo-candidates").getAttribute("role"), "group");
  assert.deepEqual(
    [...a.document.querySelectorAll(".photo-candidate")].map((button) => button.textContent.trim()),
    ["Total₹620", "Subtotal₹500"],
  );
  assert.equal(a.$("#photo-candidate-0").getAttribute("aria-label"), "Total, ₹620");
  assert.equal(a.$("#ck-amt").value, "480");
  a.$("#photo-candidate-0").click();
  assert.equal(a.$("#photo-title").textContent, "I read ₹620. Is that right?");
  assert.equal(a.$("#ck-amt").value, "480");
  a.$("#photo-yes").click();
  assert.equal(a.$("#ck-amt").value, "620");
});

test("when candidates are absent, readable amounts are choices and generic totals are localized in Malayalam", async (t) => {
  const a = await app(t, {
    scanResult: {
      kind: "bill", amount: null, final_amount: null, currency: "INR", confidence: 0.99,
      candidates: [], amounts: [{ label: "Tax", amount: 60 }, { label: "Paid", amount: 620 }],
    },
  });
  a.$("#lang-ml").click();
  await submitPhoto(a);
  assert.equal(a.$("#photo-title").textContent, T.ml.photo_total_question);
  assert.deepEqual(
    [...a.document.querySelectorAll(".photo-candidate")].map((button) => button.textContent.trim()),
    ["Tax₹60", "Paid₹620"],
  );
  assert.equal(a.$("#photo-type").textContent, T.ml.photo_type);
  a.$("#photo-cancel").click();

  const generic = await app(t, {
    scanResult: {
      kind: "price_tag", amount: 620, final_amount: 620, currency: "INR", confidence: 0.4,
      candidates: [], amounts: [],
    },
  });
  generic.$("#lang-ml").click();
  await submitPhoto(generic);
  assert.equal(generic.$("#photo-title").textContent, T.ml.photo_total_question);
  assert.equal(generic.$("#photo-candidate-0").textContent.trim(), `${T.ml.photo_total}₹620`);
  assert.equal(generic.$("#photo-type").textContent, T.ml.photo_type);
});

test("a confident final total stays in the existing confirmation even when several labeled amounts were read", async (t) => {
  const a = await app(t, {
    scanResult: {
      kind: "bill", amount: 1040, final_amount: 1040, currency: "INR", confidence: 0.99,
      candidates: [],
      amounts: [
        { label: "Subtotal", amount: 950 },
        { label: "GST", amount: 90 },
        { label: "Grand Total", amount: 1040 },
      ],
    },
  });
  await submitPhoto(a);
  assert.equal(a.$("#photo-title").textContent, "I read ₹1,040. Is that right?");
  assert.equal(a.document.querySelectorAll(".photo-candidate").length, 0);
});

test("empty candidate and amount arrays without a final amount retain the recoverable photo failure UI", async (t) => {
  const b = await app(t, {
    scanResult: {
      kind: "bill", amount: null, final_amount: null, currency: "INR", confidence: 0.98,
      candidates: [], amounts: [],
    },
  });
  await submitPhoto(b);
  assertPhotoReadFailure(b);
  assert.equal(b.$("#photo-candidate-0"), null);
  assert.equal(b.$("#ck-amt").value, "480");
});

const sharedScanResult = { kind: "upi_screen", amount: 4800, currency: "INR", confidence: 0.99 };
async function sharedApp(t, options = {}) {
  const a = await app(t, {
    query: "?share=one-use-token",
    share: {},
    scanResult: sharedScanResult,
    ...options,
  });
  const localized = T[a.document.documentElement.lang];
  for (let i = 0; i < 300; i++) {
    const title = a.$("#photo-title");
    const dialog = a.$("#photo-dialog");
    const terminal = dialog.querySelector("#photo-retry, #photo-yes, #photo-fix");
    if (
      title &&
      !dialog.hasAttribute("aria-busy") &&
      (title.textContent !== localized.photo_title || terminal)
    )
      break;
    await tick();
    if (i === 299) throw new Error("shared photo did not finish");
  }
  return a;
}

function assertPhotoReadFailure(a) {
  const dialog = a.$("#photo-dialog");
  const exactTextNodes = [...dialog.querySelectorAll("*")]
    .filter((node) => node.children.length === 0)
    .map((node) => node.textContent.trim());
  assert.ok(
    exactTextNodes.includes(T.en.photo_failed),
    `failure UI should show the exact localized error: ${dialog.textContent}`,
  );
  assert.equal(a.$("#photo-retry").textContent.trim(), T.en.photo_retry);
  assert.equal(a.$("#photo-type").textContent.trim(), T.en.photo_type);
  assert.equal(dialog.open, true);
  assert.doesNotMatch(storedPhotoData(a), /data:image|base64|synthetic image/i);
}

test("scan fetch, invalid response and unknown amount failures show the same exact photo retry/type UI", async (t) => {
  const failures = [
    ["fetch rejection", async () => { throw new Error("network failure"); }],
    ["HTTP failure", async () => ({ ok: false, json: async () => ({ error: "unavailable" }) })],
    ["invalid response", async () => ({ ok: true, json: async () => { throw new Error("invalid JSON"); } })],
    ["unknown amount", async () => ({
      ok: true,
      json: async () => ({ kind: "bill", amount: "not an amount", currency: "INR", confidence: 0.99 }),
    })],
  ];
  for (const [label, fetchImpl] of failures) {
    const a = await app(t, { fetchImpl });
    const input = openPhotoPicker(a);
    selectedPhotoInput(a);
    dispatchPhotoChange(a, input);
    await waitForPhotoCompletion(a);
    try {
      assertPhotoReadFailure(a);
    } catch (error) {
      error.message = `${label}: ${error.message}`;
      throw error;
    }
  }
});

test("photo scans abort after exactly 20 seconds and timeout uses the standard failure UI", async (t) => {
  let signal, started;
  const requestStarted = new Promise((resolve) => { started = resolve; });
  const a = await app(t, {
    fetchImpl: (_url, options) => {
      signal = options.signal;
      started();
      return new Promise((_resolve, reject) => {
        if (signal.aborted) reject(new a.window.DOMException("Aborted", "AbortError"));
        else signal.addEventListener("abort", () => reject(new a.window.DOMException("Aborted", "AbortError")), { once: true });
      });
    },
  });
  const timeouts = [], nativeSetTimeout = a.window.setTimeout.bind(a.window);
  a.window.setTimeout = (callback, delay, ...args) => {
    if (delay === 20_000) {
      timeouts.push({ callback: () => callback(...args), delay });
      return -20_000;
    }
    return nativeSetTimeout(callback, delay, ...args);
  };
  const input = openPhotoPicker(a);
  selectedPhotoInput(a);
  dispatchPhotoChange(a, input);
  assert.equal(a.$("#photo-dialog").getAttribute("aria-busy"), "true");
  await requestStarted;
  assert.equal(timeouts.length, 1);
  assert.equal(timeouts[0].delay, 20_000);
  assert.ok(signal);
  assert.equal(signal.aborted, false);
  timeouts[0].callback();
  assert.equal(signal.aborted, true, "the timer must abort the fetch controller");
  await waitForPhotoCompletion(a);
  assertPhotoReadFailure(a);
});

test("Retry returns to the chooser and preserves UPI context for the next selected image", async (t) => {
  let attempts = 0;
  const a = await app(t, {
    fetchImpl: async () => {
      attempts++;
      if (attempts === 1) throw new Error("temporary failure");
      return {
        ok: true,
        json: async () => ({ kind: "upi_screen", amount: 4800, currency: "INR", confidence: 0.99 }),
      };
    },
  });
  const firstInput = openPhotoPicker(a, { trigger: "#up-scan" });
  selectedPhotoInput(a);
  dispatchPhotoChange(a, firstInput);
  await waitForPhotoCompletion(a);
  assertPhotoReadFailure(a);
  a.$("#photo-retry").click();
  assert.ok(a.$("#photo-camera"));
  assert.ok(a.$("#photo-choose"));
  const input = a.$("#photo-camera-input");
  input.click = () => {};
  a.$("#photo-camera").click();
  assert.equal(a.$("#photo-dialog").open, false);
  selectedPhotoInput(a, "#photo-camera-input");
  dispatchPhotoChange(a, input);
  await waitForPhotoCompletion(a);
  assert.equal(attempts, 2);
  assert.deepEqual(
    a.requests.map(({ options }) => JSON.parse(options.body).context),
    ["upi", "upi"],
  );
  assert.ok(a.$("#photo-yes"));
  a.$("#photo-yes").click();
  assert.equal(a.state().view, "upi");
  assert.equal(a.$("#up-screen").value, "4800");
});

test("shared-photo Retry preserves shared-payment intent, while Type it opens the same intended-payment flow", async (t) => {
  let attempts = 0;
  const retry = await sharedApp(t, {
    fetchImpl: async () => {
      attempts++;
      if (attempts === 1) throw new Error("temporary failure");
      return { ok: true, json: async () => sharedScanResult };
    },
  });
  assertPhotoReadFailure(retry);
  retry.$("#photo-retry").click();
  assert.ok(retry.$("#photo-choose"));
  retry.$("#photo-input").click = () => {};
  retry.$("#photo-choose").click();
  selectedPhotoInput(retry);
  dispatchPhotoChange(retry, retry.$("#photo-input"));
  await waitForPhotoCompletion(retry);
  assert.equal(attempts, 2);
  assert.equal(JSON.parse(retry.requests.at(-1).options.body).context, "upi");
  retry.$("#photo-yes").click();
  assert.ok(retry.$("#share-want"), "a retried shared image still asks the intended payment");
  retry.$("#share-want").value = "480";
  retry.$("#share-check").click();
  assert.match(retry.$("#up-out .verdict").textContent, /extra zero/);
  assert.equal(retry.window.sessionStorage.length, 0);
  assert.doesNotMatch(storedPhotoData(retry), /data:image|base64|synthetic image/i);

  const typed = await sharedApp(t, {
    fetchImpl: async () => { throw new Error("temporary failure"); },
  });
  assertPhotoReadFailure(typed);
  typed.$("#photo-type").click();
  assert.ok(typed.$("#photo-fix"));
  typed.$("#photo-fix").value = "4800";
  typed.$("#photo-use").click();
  assert.ok(typed.$("#share-want"), "manual correction from a shared image still asks intended payment");
  typed.$("#share-want").value = "480";
  typed.$("#share-check").click();
  assert.match(typed.$("#up-out .verdict").textContent, /extra zero/);
  assert.equal(typed.window.sessionStorage.length, 0);
  assert.doesNotMatch(storedPhotoData(typed), /data:image|base64|synthetic image/i);
});

test("share target accepts a single image field over multipart POST without changing the installed app name", async () => {
  const manifest = JSON.parse(await readFile(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));
  assert.equal(manifest.name, "Countless");
  assert.equal(manifest.share_target.action, "/share-target");
  assert.equal(manifest.share_target.method, "POST");
  assert.equal(manifest.share_target.enctype, "multipart/form-data");
  assert.equal(manifest.share_target.params.files.length, 1);
  assert.equal(manifest.share_target.params.files[0].name, "image");
  for (const type of ["image/png", "image/jpeg", "image/webp"])
    assert.ok(manifest.share_target.params.files[0].accept.includes(type));
});

test("shared screenshot opens UPI, confirms before applying, asks intended amount and uses the existing zero check and recipient reminder", async (t) => {
  const a = await sharedApp(t);
  assert.equal(a.state().view, "upi");
  assert.equal(a.$("#v-upi").hidden, false);
  assert.equal(a.$("#up-want").value, "");
  assert.equal(a.$("#up-screen").value, "");
  assert.equal(a.$("#photo-title").textContent, "I read ₹4,800. Is that right?");
  for (const id of ["photo-yes", "photo-fix-button", "photo-cancel"]) assert.ok(a.$("#" + id));
  assert.match(a.$("#photo-dialog").textContent, /Countless never saves your photos/);
  assert.equal(a.requests.length, 1);
  assert.equal(a.requests[0].url, "/api/scan");
  assert.equal(a.requests[0].options.cache, "no-store");
  assert.deepEqual(Object.keys(JSON.parse(a.requests[0].options.body)).sort(), ["context", "image"]);
  assert.equal(JSON.parse(a.requests[0].options.body).context, "upi");
  assert.equal(a.window.location.search, "");
  assert.equal(a.shareMessages[0].token, "one-use-token");
  assert.ok(a.channels.every((c) => c.port1.closed && c.port2.closed));
  a.$("#photo-yes").click();
  assert.equal(a.$("#up-screen").value, "4800");
  assert.equal(a.$("#photo-title").textContent, "How much did you mean to pay?");
  assert.equal(a.$("#share-want").value, "");
  assert.equal(a.$("#up-out .verdict"), null);
  a.$("#share-check").click();
  assert.match(a.$("#share-error").textContent, /valid rupee amount/);
  a.$("#share-want").value = "480";
  a.$("#share-want").dispatchEvent(new a.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  assert.equal(a.$("#photo-dialog").open, false);
  assert.equal(a.$("#up-want").value, "480");
  assert.match(a.$("#up-out .verdict").textContent, /extra zero/);
  assert.match(a.$("#up-out .upi-scope").textContent, /Also check the recipient/);
  assert.doesNotMatch(JSON.stringify(a.state()), /synthetic|base64|image\/|one-use-token|screenshot/);
  assert.equal(a.window.sessionStorage.length, 0);
  assert.equal(a.state().spends.length, 0);
});

test("shared screenshot Fix it uses the corrected screen amount before asking intended amount", async (t) => {
  const a = await sharedApp(t);
  a.$("#photo-fix-button").click();
  a.$("#photo-fix").value = "480";
  a.$("#photo-use").click();
  assert.equal(a.$("#up-screen").value, "480");
  assert.ok(a.$("#share-want"));
  a.$("#share-want").value = "480";
  a.$("#share-check").click();
  assert.match(a.$("#up-out .verdict").textContent, /They match/);
  assert.match(a.$("#up-out .upi-scope").textContent, /recipient/);
  assert.equal(a.requests.length, 1);
});

test("shared screenshot cancellation never applies its amount, and intended-amount cancellation never checks a demo value", async (t) => {
  const a = await sharedApp(t);
  a.$("#photo-cancel").click();
  assert.equal(a.$("#photo-dialog").open, false);
  assert.equal(a.$("#up-screen").value, "");
  assert.equal(a.$("#up-out .verdict"), null);
  const b = await sharedApp(t);
  b.$("#photo-yes").click();
  b.$("#share-cancel").click();
  assert.equal(b.$("#photo-dialog").open, false);
  assert.equal(b.$("#up-want").value, "");
  assert.equal(b.$("#up-out .verdict"), null);
});

test("offline, expired, invalid or unsupported shared images offer manual UPI entry without AI or storage", async (t) => {
  for (const options of [
    { offline: true },
    { share: { error: "share_unavailable" } },
    { share: { error: "shared_image_only" } },
    { share: { error: "photo_size" } },
    { share: { type: "text/plain" } },
    { share: null },
    { query: "?share=unavailable", share: null },
  ]) {
    const a = await sharedApp(t, options);
    assert.equal(a.state().view, "upi");
    if (!a.$("#photo-fix")) {
      assertPhotoReadFailure(a);
      a.$("#photo-type").click();
    }
    assert.ok(a.$("#photo-fix"));
    assert.equal(a.$("#photo-yes"), null);
    assert.equal(a.requests.length, 0);
    assert.equal(a.window.location.search, "");
    assert.equal(a.$("#up-screen").value, "");
    assert.doesNotMatch(JSON.stringify(a.state()), /synthetic|base64|image\//);
    a.$("#photo-cancel").click();
    a.$("#up-scan").click();
    assert.ok(a.$(options.offline ? "#photo-fix" : "#photo-choose"));
  }
});

test("low-confidence or failed shared photo reading requires typed correction and still asks intended amount", async (t) => {
  for (const scanResult of [null, { ...sharedScanResult, confidence: 0.4 }]) {
    const a = await sharedApp(t, { scanResult });
    assert.equal(a.$("#photo-yes"), null);
    assertPhotoReadFailure(a);
    a.$("#photo-type").click();
    assert.ok(a.$("#photo-fix"));
    assert.equal(a.$("#photo-fix").value, "");
    a.$("#photo-fix").value = "4800";
    a.$("#photo-use").click();
    assert.ok(a.$("#share-want"));
    assert.equal(a.$("#up-screen").value, "4800");
  }
});

test("Price validation localizes empty, zero and malformed input, blocks purchase, and clears after correction", async (t) => {
  const a = await app(t);
  const input = a.$("#ck-amt"), error = a.$("#ck-error");
  assert.equal(error.previousElementSibling.classList.contains("money"), true);
  for (const value of ["0", "", "letters"]) {
    input.value = value;
    a.$("#ck-go").click();
    assert.equal(error.textContent, "Type a price above ₹0.");
    assert.equal(input.getAttribute("aria-invalid"), "true");
    assert.equal(a.$("#ck-out").innerHTML, "");
    assert.equal(a.$("#ck-buy"), null);
    assert.equal(a.state().spends.length, 0);
  }

  input.value = "99.50";
  input.dispatchEvent(new a.window.Event("input", { bubbles: true }));
  assert.equal(error.textContent, "");
  assert.equal(input.hasAttribute("aria-invalid"), false);
  a.$("#ck-go").click();
  assert.equal(a.$("#ck-out .stage > .rupee-line").textContent, "₹99.5");
  assert.ok(a.$("#ck-buy"));
  assert.equal(a.state().spends.length, 0);

  a.$("#lang-ml").click();
  input.value = "0";
  a.$("#ck-go").click();
  assert.equal(error.textContent, T.ml.price_above_zero);
  assert.equal(input.getAttribute("aria-invalid"), "true");
  assert.equal(a.$("#ck-out").innerHTML, "");
  assert.equal(a.$("#ck-buy"), null);
  assert.equal(a.state().spends.length, 0);
});

test("Price anchor counts, frame overflow and over-budget counts use Indian grouping", async (t) => {
  const a = await app(t);
  for (const [amount, expected] of [
    ["5", "Under ½"],
    ["480", "4"],
    ["2400", "12"],
    ["100000", "500"],
    ["1000000", "5,000"],
  ]) {
    a.$("#ck-amt").value = amount;
    a.$("#ck-go").click();
    assert.equal(a.$("#ck-out .hero .n").textContent, expected, amount);
  }
  assert.equal(a.$("#ck-out .stage > .rupee-line").textContent, "₹10,00,000");
  assert.equal(a.$("#ck-out .frame .t.more").textContent, "+4,970");
  assert.match(a.$("#ck-out .card > .big").textContent, /Over by about 8,321 lunches/);
});

test("Price shows localized weeks of the effective monthly budget and avoids division by zero", async (t) => {
  const monthly = await app(t, {
    saved: { budget: 6500, budgetPeriod: "month", unit: "a4" },
  });
  monthly.$("#ck-amt").value = "45000";
  monthly.$("#ck-go").click();
  assert.equal(
    monthly.$("#ck-out [data-budget-weeks]").textContent,
    "about 30 weeks of your budget",
  );
  monthly.$("#lang-ml").click();
  monthly.$("#ck-amt").value = "45000";
  monthly.$("#ck-go").click();
  assert.equal(
    monthly.$("#ck-out [data-budget-weeks]").textContent,
    T.ml.budget_weeks.replace("{n}", "30"),
  );

  const noWeeklyAllowance = await app(t, {
    saved: { budget: 1, budgetPeriod: "month", unit: "a4" },
  });
  noWeeklyAllowance.$("#ck-amt").value = "45000";
  noWeeklyAllowance.$("#ck-go").click();
  assert.equal(noWeeklyAllowance.$("#ck-out [data-budget-weeks]"), null);
  assert.doesNotMatch(noWeeklyAllowance.$("#ck-out").textContent, /NaN|Infinity/);
});

test("Change exact, over and short payments report the right notes and running total", async (t) => {
  const a = await app(t);
  a.$("#t-change").click();
  a.$("#ch-clear").click();
  const bill = a.$("#ch-bill");
  bill.value = "100";
  bill.dispatchEvent(new a.window.Event("input", { bubbles: true }));
  a.$('[data-add="note:100"]').click();
  assert.equal(a.$("#ch-out .verdict strong").textContent, T.en.exact);
  assert.equal(a.$("#ch-sum").textContent, "₹100");

  a.$('[data-add="note:20"]').click();
  assert.equal(a.$("#ch-out .hero .n.cash-amount").textContent, "₹20");
  assert.equal(a.$("#ch-sum").textContent, "₹120");

  a.$("#ch-clear").click();
  bill.value = "180";
  bill.dispatchEvent(new a.window.Event("input", { bubbles: true }));
  a.$('[data-add="note:100"]').click();
  assert.equal(a.$("#ch-out .verdict strong").textContent, T.en.not_enough);
  assert.match(a.$("#ch-out .verdict p").textContent, /₹80/);
  assert.equal(a.$("#ch-sum").textContent, "₹100");
});

test("new Ask comparison and savings questions render local anchors and exact weekly plans", async (t) => {
  const a = await app(t);
  a.$("#t-ask").click();
  const ask = (question) => {
    a.$("#ask-q").value = question;
    a.$("#ask-go").click();
  };
  const comparisons = [
    {
      question: "is ₹450 more than ₹540",
      amounts: ["₹450", "₹540"],
      anchors: ["about 4 lunches", "about 4½ lunches"],
      summary: /₹540 is more; ₹450 is cheaper\./,
      difference: /₹90 more, about 1 lunch\./,
    },
    {
      question: "which is cheaper, ₹450 or ₹520",
      amounts: ["₹450", "₹520"],
      anchors: ["about 4 lunches", "about 4½ lunches"],
      summary: /₹520 is more; ₹450 is cheaper\./,
      difference: /₹70 more, about ½ lunch\./,
    },
    {
      question: "₹450 is cheaper than ₹520",
      amounts: ["₹450", "₹520"],
      anchors: ["about 4 lunches", "about 4½ lunches"],
      summary: /₹520 is more; ₹450 is cheaper\./,
      difference: /₹70 more, about ½ lunch\./,
    },
    {
      question: "₹450 costs less; ₹520 costs more",
      amounts: ["₹450", "₹520"],
      anchors: ["about 4 lunches", "about 4½ lunches"],
      summary: /₹520 is more; ₹450 is cheaper\./,
      difference: /₹70 more, about ½ lunch\./,
    },
    {
      question: "is ₹450 less than ₹520",
      amounts: ["₹450", "₹520"],
      anchors: ["about 4 lunches", "about 4½ lunches"],
      summary: /₹520 is more; ₹450 is cheaper\./,
      difference: /₹70 more, about ½ lunch\./,
    },
    {
      question: "which is less, 450 or 520",
      amounts: ["₹450", "₹520"],
      anchors: ["about 4 lunches", "about 4½ lunches"],
      summary: /₹520 is more; ₹450 is cheaper\./,
      difference: /₹70 more, about ½ lunch\./,
    },
    {
      question: "which is smaller, 450 or 520",
      amounts: ["₹450", "₹520"],
      anchors: ["about 4 lunches", "about 4½ lunches"],
      summary: /₹520 is more; ₹450 is cheaper\./,
      difference: /₹70 more, about ½ lunch\./,
    },
    {
      question: "450 or 520",
      amounts: ["₹450", "₹520"],
      anchors: ["about 4 lunches", "about 4½ lunches"],
      summary: /₹520 is more; ₹450 is cheaper\./,
      difference: /₹70 more, about ½ lunch\./,
    },
    {
      question: "100 or 100",
      amounts: ["₹100", "₹100"],
      anchors: ["about 1½ auto rides", "about 1½ auto rides"],
      summary: /They're the same\./,
      difference: null,
    },
    {
      question: "compare ₹100 and ₹100",
      amounts: ["₹100", "₹100"],
      anchors: ["about 1½ auto rides", "about 1½ auto rides"],
      summary: /They're the same\./,
      difference: null,
    },
    {
      question: "1,00,000 vs 95,000",
      amounts: ["₹1,00,000", "₹95,000"],
      anchors: ["about 500 movie tickets", "about 475 movie tickets"],
      summary: /₹1,00,000 is more; ₹95,000 is cheaper\./,
      difference: /₹5,000 more, about 25 movie tickets\./,
    },
  ];
  for (const comparison of comparisons) {
    ask(comparison.question);
    const text = a.$("#ask-out").textContent;
    assert.match(text, comparison.summary);
    if (comparison.difference) assert.match(text, comparison.difference);
    else assert.doesNotMatch(text, /₹0|Exact difference/);
    const options = [...a.document.querySelectorAll("#ask-out .comparison-option")];
    assert.equal(options.length, 2);
    options.forEach((option, index) => {
      assert.equal(option.querySelector(".big").textContent, comparison.anchors[index]);
      assert.equal(option.querySelector(".rupee-line").textContent, comparison.amounts[index]);
    });
    assert.equal(a.requests.length, 0);
  }

  ask("how long to save ₹3000 if I save ₹200 a week");
  assert.equal(a.$("#ask-out .hero .n").textContent, "15");
  assert.equal(a.$("#ask-out .hero .w").textContent, T.en.weeks_word);
  assert.match(a.$("#ask-out .savings-goal").textContent, /₹3,000/);
  assert.match(a.$("#ask-out .savings-goal .big").textContent, /movie tickets/i);

  ask("I want to save ₹3000 for shoes");
  assert.ok(a.$("#ask-out .stage.savings-goal"));
  assert.match(a.$("#ask-out .stage.savings-goal .hero .w").textContent, /movie tickets/i);
  for (const [rate, weeks] of [[100, 30], [200, 15], [500, 6]]) {
    assert.equal(
      a.$(`[data-savings-rate="${rate}"] [data-save-weeks]`).textContent,
      String(weeks),
    );
  }
  a.$("#lang-ml").click();
  ask("ഏതാണ് വിലകുറഞ്ഞത്, ₹450 അല്ലെങ്കിൽ ₹520");
  const mlText = a.$("#ask-out").textContent;
  assert.match(mlText, /₹520 ആണ് കൂടുതൽ; ₹450 ആണ് കുറവ്\./);
  assert.match(mlText, /₹70 കൂടുതൽ, ഏകദേശം/);
  assert.equal(a.document.querySelectorAll("#ask-out .comparison-option").length, 2);
  const mlSpeech = say(a, '#ask-out [data-say="ask"]');
  assert.equal(a.spoken.at(-1).lang, "ml-IN");
  assert.match(a.spoken.at(-1).voice.lang, /^ml/);
  assert.match(mlSpeech, /എഴുപത് രൂപ/);
  assert.doesNotMatch(mlSpeech, /[0-9₹½]/);
  assert.equal(a.requests.length, 0);
});

test("Setup Save marks exact invalid fields, summarizes named errors, and leaves saved data untouched until valid", async (t) => {
  const a = await app(t);
  a.$("#t-setup").click();
  const before = structuredClone(a.state());
  for (const [id, value] of [
    ["#st-price-0", "0"],
    ["#st-name-1", ""],
    ["#st-plural-2", ""],
    ["#st-budget", "0"],
  ])
    a.$(id).value = value;

  a.$("#st-save").click();
  for (const id of ["#st-price-0", "#st-name-1", "#st-plural-2", "#st-budget"]) {
    const input = a.$(id), error = a.$(`${id}-error`);
    assert.equal(input.getAttribute("aria-invalid"), "true", id);
    assert.ok(error, `missing inline error for ${id}`);
    assert.equal(input.closest(".f, .money").nextElementSibling, error);
  }
  assert.equal(
    a.$("#st-price-0-error").textContent,
    T.en.setup_price_error.replace("{name}", "Chai"),
  );
  assert.equal(
    a.$("#st-name-1-error").textContent,
    T.en.setup_name_error.replace("{n}", "2"),
  );
  assert.equal(
    a.$("#st-plural-2-error").textContent,
    T.en.setup_plural_error.replace("{name}", "Auto ride"),
  );
  assert.equal(a.$("#st-budget-error").textContent, T.en.setup_budget_error);
  assert.match(a.$("#st-msg").textContent, /Chai price must be more than ₹0/);
  assert.match(a.$("#st-msg").textContent, /Budget must be more than ₹0/);
  assert.match(a.$("#st-msg").textContent, /anchor 2 a name/);
  assert.match(a.$("#st-msg").textContent, /Auto ride a plural name/);
  assert.deepEqual(a.state().anchors, before.anchors);
  assert.equal(a.state().budget, before.budget);

  for (const [id, value] of [
    ["#st-price-0", "20"],
    ["#st-name-1", "Lunch"],
    ["#st-plural-2", "auto rides"],
    ["#st-budget", "1800"],
  ]) {
    const input = a.$(id);
    input.value = value;
    input.dispatchEvent(new a.window.Event("input", { bubbles: true }));
    assert.equal(input.hasAttribute("aria-invalid"), false, `${id} marker should clear`);
    assert.equal(a.$(`${id}-error`), null, `${id} inline message should clear`);
  }
  a.$("#st-save").click();
  assert.equal(a.state().anchors[0].price, 20);
  assert.equal(a.state().budget, 1800);
});

test("Week Add announces in its in-flow status region without opening the toast", async (t) => {
  const a = await app(t);
  a.$("#t-budget").click();
  a.$("#bd-amt").value = "120";
  a.$("#bd-add").click();
  const status = a.$("#bd-status");
  assert.equal(a.state().spends.length, 1);
  assert.match(status.textContent, /^Added\./);
  assert.equal(status.tagName, "P");
  assert.ok(status.classList.contains("week-status"));
  assert.equal(status.nextElementSibling.id, "bd-list");
  assert.equal(a.$("#toast").classList.contains("on"), false);
  assert.notEqual(status, a.$("#toast"));
});

test("Malayalam translates every fixed data-t string and placeholder without translating allowed product names", async (t) => {
  const a = await app(t);
  a.$("#lang-ml").click();
  for (const element of a.document.querySelectorAll("[data-t]")) {
    const key = element.dataset.t;
    assert.equal(typeof T.ml[key], "string", `missing Malayalam copy for ${key}`);
    assert.equal(element.textContent, T.ml[key], `untranslated or stale text for ${key}`);
  }
  for (const element of a.document.querySelectorAll("[data-tp]")) {
    const key = element.dataset.tp;
    assert.equal(element.placeholder, T.ml[key], `untranslated placeholder for ${key}`);
  }
  assert.equal(a.$("header .word").firstChild.textContent.trim(), "Countless");
  assert.equal(a.$("#lang-en").textContent.trim(), "EN");
  assert.equal(a.$("#lang-ml").textContent.trim(), "മ");
  assert.equal(a.$("#t-upi span").textContent, "UPI");
  a.$("#t-setup").click();
  assert.equal(a.$("#st-name-0").placeholder, T.ml.anchor_placeholder);
  assert.equal(a.$('#o-lang [data-v="en"]').textContent, T.ml.language_english);
});

test("Setup share tip and incoming screenshot prompts are localized in Malayalam with Countless unchanged", async (t) => {
  const a = await sharedApp(t, { saved: { lang: "ml" } });
  assert.equal(a.$("#photo-title").textContent, "₹4,800 എന്നാണ് വായിച്ചത്. ശരിയാണോ?");
  assert.match(a.$("#photo-dialog").textContent, /Countless/);
  a.$("#photo-yes").click();
  assert.equal(a.$("#photo-title").textContent, T.ml.shared_intended);
  a.$("#share-cancel").click();
  a.$("#t-setup").click();
  assert.equal(a.$('[data-t="share_tip"]').textContent, T.ml.share_tip);
  a.$("#lang-en").click();
  assert.equal(a.$('[data-t="share_tip"]').textContent, "Tip: install Countless to your home screen, then share a UPI screenshot straight to it.");
});


test("voice input adds a mic beside every entry, asks permission only on tap, and confirms before filling", async (t) => {
  const a = await app(t, { speechRecognition: true });
  const selectors = ["#ck-amt", "#ask-q", "#ch-bill", "#up-want", "#up-screen", "#bd-amt"];
  for (const selector of selectors) {
    const input = a.$(selector);
    assert.ok(input, `expected entry ${selector}`);
    const host = input.closest(".money, .askbox, .voice-field");
    assert.ok(host?.querySelector(".voice-mic"), `${selector} should have a mic in its field`);
  }
  assert.equal(a.recognitions.length, 0, "the browser must not be asked for microphone access before a tap");

  const input = a.$("#ck-amt"), mic = input.closest(".money").querySelector(".voice-mic");
  input.value = "";
  mic.click();
  const feedback = mic.closest(".money").nextElementSibling.nextElementSibling;
  const first = a.recognitions.at(-1);
  assert.equal(first.lang, "en-IN");
  assert.equal(first.started, true);
  assert.ok(mic.classList.contains("listening"));
  assert.equal(mic.querySelector(".voice-mic-label").textContent, T.en.listening);
  assert.equal(feedback.querySelector('[role="status"]').textContent, T.en.listening);
  assert.equal(input.value, "", "a transcript must not be filled while listening");

  first.onresult({ results: [[{ transcript: "four eighty" }]] });
  first.onend();
  assert.ok(!mic.classList.contains("listening"));
  assert.equal(input.value, "", "a heard amount still waits for confirmation");
  assert.equal(feedback.querySelector('[role="status"]').textContent, "Heard ₹480. Use this?");
  feedback.querySelector("[data-voice-retry]").click();
  const second = a.recognitions.at(-1);
  assert.equal(second.lang, "en-IN");
  second.onresult({ results: [[{ transcript: "twelve hundred" }]] });
  second.onend();
  assert.equal(input.value, "", "Try again must not accept the previous transcript");
  assert.equal(feedback.querySelector('[role="status"]').textContent, "Heard ₹1,200. Use this?");
  feedback.querySelector("[data-voice-use]").click();
  assert.equal(input.value, "1200");
  assert.equal(feedback.hidden, true);

  a.$("#t-setup").click();
  await tick();
  assert.ok(a.$("#st-budget").closest(".money, .voice-field")?.querySelector(".voice-mic"),
    "dynamically rendered Setup fields also receive a mic");
  a.$("#lang-ml").click();
  const ask = a.$("#ask-q");
  ask.value = "വില എത്ര?";
  const askMic = a.$("#ask-mic");
  askMic.click();
  const denied = a.recognitions.at(-1);
  assert.equal(denied.lang, "ml-IN");
  denied.onerror({ error: "not-allowed" });
  assert.equal(ask.value, "വില എത്ര?", "denied mic access must preserve typing");
  assert.equal(askMic.closest(".askbox").nextElementSibling.querySelector('[role="status"]').textContent,
    T.ml.voice_unavailable);
});

test("voice input falls back calmly when unsupported and speaks a confirmed amount only when read-aloud is enabled", async (t) => {
  const unsupported = await app(t);
  const input = unsupported.$("#ck-amt"), mic = input.closest(".money").querySelector(".voice-mic");
  mic.click();
  const feedback = mic.closest(".money").nextElementSibling.nextElementSibling;
  assert.equal(unsupported.recognitions.length, 0);
  assert.equal(feedback.querySelector('[role="status"]').textContent,
    "Voice isn't available here, please type the amount.");
  input.value = "95";
  input.dispatchEvent(new unsupported.window.Event("input", { bubbles: true }));
  assert.equal(input.value, "95", "manual typing remains available");
  assert.equal(unsupported.spoken.length, 0);

  const supported = await app(t, { speechRecognition: true });
  supported.$("#t-setup").click();
  supported.$("#s-ear").click();
  supported.$("#t-check").click();
  const amount = supported.$("#ck-amt"), amountMic = amount.closest(".money").querySelector(".voice-mic");
  amount.value = "";
  amountMic.click();
  const recognition = supported.recognitions.at(-1);
  recognition.onresult({ results: [[{ transcript: "four eighty" }]] });
  recognition.onend();
  assert.equal(amount.value, "", "confirmation is required before the amount is used");
  amountMic.closest(".money").nextElementSibling.nextElementSibling
    .querySelector("[data-voice-use]").click();
  assert.equal(amount.value, "480");
  assert.match(supported.spoken[0].text.toLowerCase(), /four hundred and eighty rupees/);
  assert.equal(supported.spoken[0].lang, "en-IN");
});

test("read-aloud has Pause/Resume and Stop; only one reading continues and navigation cancels it", async (t) => {
  const a = await app(t);
  for (const group of a.document.querySelectorAll(".speech-controls")) {
    assert.ok(group.querySelector("[data-speech-pause]"), "each read-aloud group has Pause");
    assert.ok(group.querySelector("[data-speech-stop]"), "each read-aloud group has Stop");
  }
  const group = a.$('#ck-out [data-say="check"]').closest(".speech-controls"),
    read = group.querySelector("[data-say]"),
    pause = group.querySelector("[data-speech-pause]"),
    stop = group.querySelector("[data-speech-stop]");
  read.click();
  const original = a.spoken.at(-1);
  assert.equal(pause.disabled, false);
  pause.click();
  assert.equal(pause.dataset.speechMode, "resume");
  assert.equal(pause.textContent, T.en.resume_reading);
  assert.equal(stop.disabled, false);
  pause.click();
  assert.equal(pause.dataset.speechMode, "pause");
  assert.equal(a.spoken.at(-1).text, original.text, "Resume restarts the paused result from its first phrase");
  const resumed = a.spoken.at(-1);
  read.click();
  assert.equal(a.spoken.length, 3, "a new tap starts one new reading and replaces the previous one");
  resumed.onend?.();
  a.runSpeechPauses();
  assert.equal(a.spoken.length, 3, "the cancelled reading cannot continue");
  stop.click();
  assert.equal(pause.disabled, true);
  assert.equal(stop.disabled, true);

  read.click();
  const navigating = a.spoken.at(-1);
  a.$("#t-budget").click();
  assert.equal(pause.disabled, true);
  assert.equal(stop.disabled, true);
  navigating.onend?.();
  a.runSpeechPauses();
  assert.equal(a.spoken.length, 4, "changing screens stops speech instead of starting another phrase");
});

test("discreet mode stays tap-only and vibration-free, reveals optional rupee lines on tap, and persists", async (t) => {
  const a = await app(t), vibrations = [];
  Object.defineProperty(a.window.navigator, "vibrate", {
    configurable: true,
    value: (pattern) => { vibrations.push(pattern); return true; },
  });
  a.$("#t-setup").click();
  a.$("#s-discreet").click();
  assert.ok(a.document.documentElement.hasAttribute("data-discreet"));
  a.$("#t-check").click();
  a.$("#ck-amt").value = "480";
  a.$("#ck-go").click();
  let reveal = a.$("#ck-out .rupee-reveal");
  assert.ok(reveal);
  assert.equal(reveal.textContent, T.en.tap_to_show_rupees);
  assert.equal(a.$("#ck-out .rupee-line"), null);
  assert.equal(a.spoken.length, 0, "rendering a result never reads it aloud");
  reveal.click();
  assert.equal(a.$("#ck-out .rupee-line").textContent, "₹480");

  a.$("#t-upi").click();
  a.$("#up-want").value = "480";
  a.$("#up-screen").value = "4800";
  a.$("#up-go").click();
  assert.ok(a.$("#up-out .rupee-reveal"));
  assert.equal(a.spoken.length, 0);
  a.$("#t-ask").click();
  a.$("#ask-q").value = "which is cheaper, ₹450 or ₹520";
  a.$("#ask-go").click();
  assert.ok(a.$("#ask-out .rupee-reveal"));
  assert.equal(a.spoken.length, 0);
  a.$("#t-budget").click();
  assert.ok(a.$("#bd-out .rupee-reveal"));
  assert.equal(a.spoken.length, 0);
  a.$("#t-change").click();
  a.$("#ch-clear").click();
  a.$("#ch-bill").value = "180";
  a.$('[data-add="note:200"]').click();
  assert.equal(a.$("#ch-out .hero .n.cash-amount").textContent, "₹20",
    "exact Change cash remains visible as required");
  assert.equal(a.spoken.length, 0);
  assert.deepEqual(vibrations, []);

  const restored = await app(t, { saved: a.state() });
  assert.equal(restored.state().discreet, true);
  assert.ok(restored.document.documentElement.hasAttribute("data-discreet"));
  setRupeePreference(restored, false);
  restored.$("#t-check").click();
  restored.$("#ck-amt").value = "480";
  restored.$("#ck-go").click();
  assert.equal(restored.$("#ck-out .rupee-line"), null);
  assert.equal(restored.$("#ck-out .rupee-reveal"), null);
});
