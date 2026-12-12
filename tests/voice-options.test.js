import test from "node:test";
import assert from "node:assert/strict";
import {
  englishSpeechText,
  rankVoices,
  selectVoice,
  sentencePhrases,
  voiceKey,
} from "../frontend/voice-options.js";

const voice = (name, lang, voiceURI = `${lang}:${name}`) => ({
  name,
  lang,
  voiceURI,
});

test("rankVoices excludes other languages and prefers exact Indian locales first", () => {
  const englishNatural = voice("Natural English", "en-US");
  const englishIndia = voice("Basic English", "EN_in");
  const malayalamNeural = voice("Neural Malayalam", "ml-IN");
  const malayalamUS = voice("Malayalam", "ml-US");
  const rankedEnglish = rankVoices(
    [malayalamNeural, englishNatural, englishIndia, malayalamUS],
    "en",
  );
  assert.deepEqual(rankedEnglish, [englishIndia, englishNatural]);
  assert.deepEqual(rankVoices([englishNatural, malayalamNeural, malayalamUS], "ml"), [
    malayalamNeural,
    malayalamUS,
  ]);
  assert.deepEqual(rankVoices([englishNatural], "fr"), []);
});

test("rankVoices prioritizes voice-name quality within the same locale", () => {
  const natural = voice("Kiran Natural", "en-IN");
  const neural = voice("Kiran Neural", "en-IN");
  const enhanced = voice("Kiran Premium", "en-IN");
  const google = voice("Google English", "en-IN");
  const ordinary = voice("Kiran", "en-IN");
  assert.deepEqual(
    rankVoices([ordinary, google, enhanced, neural, natural], "en-IN"),
    [natural, neural, enhanced, google, ordinary],
  );
  assert.equal(selectVoice([google, voice("CloudNeuralVoice", "en-IN")], "en").name, "CloudNeuralVoice");
});

test("selectVoice honors an available saved key and falls back if it disappeared", () => {
  const best = voice("Natural English", "en-IN");
  const saved = voice("Enhanced English", "en-US");
  const voices = [best, saved];
  assert.equal(selectVoice(voices, "en", voiceKey(saved)), saved);
  assert.equal(selectVoice(voices, "en", "missing-saved-voice"), best);
  assert.equal(selectVoice([voice("Malayalam", "ml-IN")], "en"), null);
});

test("voiceKey uses URI or name fallback and normalized locale, and ranking removes duplicates", () => {
  const first = voice("English Natural", "EN_in", "device:english-voice");
  const duplicate = voice("English Natural (duplicate)", "en-IN", "device:english-voice");
  assert.equal(voiceKey(first), voiceKey(duplicate));
  assert.deepEqual(rankVoices([duplicate, first], "en"), [first]);
  assert.equal(
    voiceKey({ name: "Named voice", lang: "ML_in" }),
    voiceKey({ name: "Named voice", lang: "ml-IN" }),
  );
  assert.notEqual(
    voiceKey({ name: "Named voice", lang: "ml-IN" }),
    voiceKey({ name: "Named voice", lang: "ml-US" }),
  );
});

test("englishSpeechText says common rupee amounts naturally", () => {
  assert.equal(englishSpeechText("480 rupees"), "four hundred and eighty rupees");
  assert.equal(englishSpeechText("₹1,240"), "one thousand two hundred and forty rupees");
  assert.equal(englishSpeechText("₹1,500"), "one thousand five hundred rupees");
  assert.equal(englishSpeechText("₹1.50"), "one rupee and fifty paise");
  assert.equal(englishSpeechText("₹0.25"), "twenty-five paise");
  assert.equal(
    englishSpeechText("That’s 100000 rupees and 25 paise."),
    "That’s one lakh rupees and twenty-five paise.",
  );
  assert.equal(
    englishSpeechText("Ask: ₹12,34,567.50. Change: ₹0.25."),
    "Ask: twelve lakh thirty-four thousand five hundred and sixty-seven rupees and fifty paise. Change: twenty-five paise.",
  );
});

test("englishSpeechText handles ordinary numbers, paise, fractions, and Indian scales", () => {
  assert.equal(englishSpeechText("You have 12 paise and 3 items."), "You have twelve paise and three items.");
  assert.equal(englishSpeechText("There are 2.5 cups left."), "There are two and a half cups left.");
  assert.equal(englishSpeechText("We have 1 and a half days."), "We have one and a half days.");
  assert.equal(englishSpeechText("Rate 1.05."), "Rate one point zero five.");
  assert.equal(englishSpeechText("Balance ₹10,000,000."), "Balance one crore rupees.");
});

test("sentencePhrases retains punctuation and does not split decimals or return empty phrases", () => {
  assert.deepEqual(
    sentencePhrases("  Balance is 1.50 rupees. Next! മലയാളം കഴിഞ്ഞു।  "),
    ["Balance is 1.50 rupees.", "Next!", "മലയാളം കഴിഞ്ഞു।"],
  );
  assert.deepEqual(sentencePhrases("One... Two? 3.5 remains!"), [
    "One...",
    "Two?",
    "3.5 remains!",
  ]);
  assert.deepEqual(sentencePhrases("  ...  "), ["..."]);
  assert.deepEqual(sentencePhrases("   "), []);
});
