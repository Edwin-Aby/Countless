import test from "node:test";
import assert from "node:assert/strict";
import { parseSpokenAmount } from "../frontend/spoken-amount.js";

test("spoken English and shopkeeper shorthand resolve to exact rupee amounts", () => {
  for (const [phrase, amount] of [
    ["four eighty", 480],
    ["four hundred and eighty", 480],
    ["480 rupees", 480],
    ["one thousand two hundred", 1200],
    ["twelve hundred", 1200],
    ["two thousand five hundred", 2500],
    ["1.5 lakh", 150000],
    ["one point five lakh", 150000],
    ["₹1,00,000", 100000],
  ]) {
    assert.equal(parseSpokenAmount(phrase, "en-IN"), amount, phrase);
  }
});

test("spoken Malayalam numerals, hundreds, thousands, and lakh amounts are understood", () => {
  for (const [phrase, amount] of [
    ["നാനൂറ്റി എൺപത് രൂപ", 480],
    ["നാനൂറ്റിയമ്പത് രൂപ", 450],
    ["രണ്ടായിരത്തി അഞ്ഞൂറ് രൂപ", 2500],
    ["ഒന്നര ലക്ഷം", 150000],
    ["൪൮൦ രൂപ", 480],
  ]) {
    assert.equal(parseSpokenAmount(phrase, "ml-IN"), amount, phrase);
  }
});

test("unclear, malformed, and out-of-range speech is not guessed", () => {
  for (const phrase of ["", "banana", "four eighty rupees and 20 paise", "₹1,23,45", "two crore"])
    assert.equal(parseSpokenAmount(phrase), null, phrase);
});
