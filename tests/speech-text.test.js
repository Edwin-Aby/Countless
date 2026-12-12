import test from "node:test";
import assert from "node:assert/strict";
import {
  malayalamNumber,
  malayalamSpeechText,
} from "../frontend/speech-text.js";

test("malayalamNumber speaks natural units, hundreds, and requested scale values", () => {
  assert.equal(malayalamNumber(0), "പൂജ്യം");
  assert.equal(malayalamNumber(4), "നാല്");
  assert.equal(malayalamNumber(300), "മുന്നൂറ്");
  assert.equal(malayalamNumber(480), "നാനൂറ്റി എൺപത്");
  assert.equal(malayalamNumber(1240), "ആയിരത്തി ഇരുന്നൂറ്റി നാല്പത്");
  assert.equal(malayalamNumber(1500), "ആയിരത്തി അഞ്ഞൂറ്");
  assert.equal(malayalamNumber(12500), "പന്ത്രണ്ടായിരത്തി അഞ്ഞൂറ്");
  assert.equal(malayalamNumber(100000), "ഒരു ലക്ഷം");
  assert.equal(malayalamNumber(123456), "ഒരു ലക്ഷത്തി ഇരുപത്തിമൂന്ന് ആയിരത്തി നാനൂറ്റി അമ്പത്തിയാറ്");
  assert.equal(malayalamNumber(10000000), "ഒരു കോടി");
  assert.equal(malayalamNumber(10000001), "ഒരു കോടി ഒന്ന്");
  assert.throws(() => malayalamNumber(-1), RangeError);
  assert.throws(() => malayalamNumber(1.5), RangeError);
});

test("currency amounts become natural rupee and paise words", () => {
  assert.equal(malayalamSpeechText("₹480"), "നാനൂറ്റി എൺപത് രൂപ");
  assert.equal(malayalamSpeechText("₹1,240"), "ആയിരത്തി ഇരുന്നൂറ്റി നാല്പത് രൂപ");
  assert.equal(malayalamSpeechText("₹1,500"), "ആയിരത്തി അഞ്ഞൂറ് രൂപ");
  assert.equal(malayalamSpeechText("₹12,500"), "പന്ത്രണ്ടായിരത്തി അഞ്ഞൂറ് രൂപ");
  assert.equal(malayalamSpeechText("₹1,00,000"), "ഒരു ലക്ഷം രൂപ");
  assert.equal(malayalamSpeechText("₹1,00,00,000"), "ഒരു കോടി രൂപ");
  assert.equal(malayalamSpeechText("₹100000.25"), "ഒരു ലക്ഷം രൂപ ഇരുപത്തിയഞ്ച് പൈസ");
  assert.equal(malayalamSpeechText("₹1.50"), "ഒരു രൂപ അമ്പത് പൈസ");
  assert.equal(malayalamSpeechText("₹0.25"), "ഇരുപത്തിയഞ്ച് പൈസ");
  assert.equal(malayalamSpeechText("₹0"), "പൂജ്യം രൂപ");
  assert.equal(malayalamSpeechText("₹1.999"), "രണ്ട് രൂപ");
});

test("ordinary numeric counts, Malayalam numerals, decimals, and halves are spoken", () => {
  assert.equal(malayalamSpeechText("4 ഊണ്"), "നാല് ഊണ്");
  assert.equal(malayalamSpeechText("൪ ഊണ്"), "നാല് ഊണ്");
  assert.equal(malayalamSpeechText("12½"), "പന്ത്രണ്ടര");
  assert.equal(malayalamSpeechText("4½ ഊണ്"), "നാലര ഊണ്");
  assert.equal(malayalamSpeechText("3½ ഊണ്"), "മൂന്നര ഊണ്");
  assert.equal(malayalamSpeechText("23½ ഊണ്"), "ഇരുപത്തിമൂന്നര ഊണ്");
  assert.equal(malayalamSpeechText("24½ ഊണ്"), "ഇരുപത്തിനാലര ഊണ്");
  assert.equal(malayalamSpeechText("25½ ഊണ്"), "ഇരുപത്തിയഞ്ചര ഊണ്");
  assert.equal(malayalamSpeechText("1000½ ഊണ്"), "ആയിരം പോയിന്റ് അഞ്ച് ഊണ്");
  assert.equal(malayalamSpeechText("½ ശേഷിക്കുന്നു"), "അര ശേഷിക്കുന്നു");
  assert.equal(malayalamSpeechText("0.5"), "അര");
  assert.equal(malayalamSpeechText("1.5"), "ഒന്നര");
  assert.equal(malayalamSpeechText("0.25"), "പൂജ്യം പോയിന്റ് ഇരുപത്തിയഞ്ച്");
  assert.equal(malayalamSpeechText("1.05"), "ഒന്ന് പോയിന്റ് പൂജ്യം അഞ്ച്");
  assert.equal(malayalamSpeechText("-4"), "മൈനസ് നാല്");
  assert.equal(malayalamSpeechText("−₹480"), "മൈനസ് നാനൂറ്റി എൺപത് രൂപ");
});

test("mixed result prose and punctuation stay intact except for speech number tokens", () => {
  const result = "ഈ ആഴ്ച 4 ഊണ് ബാക്കി. ₹480 മാത്രം!";
  assert.equal(
    malayalamSpeechText(result),
    "ഈ ആഴ്ച നാല് ഊണ് ബാക്കി. നാനൂറ്റി എൺപത് രൂപ മാത്രം!",
  );
  assert.equal(
    malayalamSpeechText("അരയിൽ താഴെ; ₹0.25 മാത്രം."),
    "അരയിൽ താഴെ; ഇരുപത്തിയഞ്ച് പൈസ മാത്രം.",
  );
  assert.equal(
    malayalamSpeechText("പണം സുരക്ഷിതമായി സൂക്ഷിച്ചിരിക്കുന്നു."),
    "പണം സുരക്ഷിതമായി സൂക്ഷിച്ചിരിക്കുന്നു.",
  );
  assert.equal(malayalamSpeechText("Bad grouping: ₹1,23."), "Bad grouping: ₹1,23.");
  assert.equal(result, "ഈ ആഴ്ച 4 ഊണ് ബാക്കി. ₹480 മാത്രം!");
});
