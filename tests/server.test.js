import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server/app.js";
import { SCAN_SCHEMA } from "../server/ai.js";

function completion(value) {
  return { choices: [{ message: { content: JSON.stringify(value) } }] };
}

function validIntent(overrides = {}) {
  return {
    type: "price",
    amount: 480,
    friends: null,
    people: null,
    a: null,
    b: null,
    weeks: null,
    ...overrides,
  };
}

async function withServer(complete, run) {
  const app = createApp({ complete });
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

async function post(base, route, body) {
  return fetch(`${base}${route}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function assertNoStore(response) {
  assert.match(response.headers.get("cache-control") || "", /no-store/i);
  assert.equal(response.headers.get("pragma"), "no-cache");
  assert.equal(response.headers.get("expires"), "0");
}

const samplePng = `data:image/png;base64,${Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from("bounded-test-image"),
]).toString("base64")}`;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

function validScan(overrides = {}) {
  const { amount = 480, final_amount = amount, ...rest } = overrides;
  return {
    kind: "bill",
    amount,
    final_amount,
    currency: "INR",
    confidence: 0.9,
    candidates: [],
    amounts: [],
    ...rest,
  };
}

function jpegDataUrl(size) {
  const bytes = Buffer.alloc(size);
  bytes.set([0xff, 0xd8, 0xff]);
  return `data:image/jpeg;base64,${bytes.toString("base64")}`;
}

test("share-target server fallback never parses or processes a screenshot and redirects without caching", async () => {
  let calls = 0;
  await withServer(async () => { calls += 1; }, async (base) => {
    for (const headers of [
      { "content-type": "multipart/form-data; boundary=test" },
      { "content-type": "application/json" },
    ]) {
      const response = await fetch(base + "/share-target", {
        method: "POST", headers, body: "invalid body that must not be parsed", redirect: "manual",
      });
      assert.equal(response.status, 303);
      assertNoStore(response);
      assert.equal(response.headers.get("location"), "/?share=unavailable");
      assert.equal(await response.text(), "");
    }
    assert.equal(calls, 0);
  });
});

test("POST /api/ask validates operands and normalizes a friends split in code", async () => {
  const received = [];
  await withServer(
    async (payload) => {
      received.push(payload);
      return completion(
        validIntent({ type: "split", amount: 900, friends: 2 }),
      );
    },
    async (base) => {
      const response = await post(base, "/api/ask", {
        question: "Split ₹900 with 2 friends",
        language: "en",
      });
      assert.equal(response.status, 200);
      assertNoStore(response);
      const body = await response.json();
      assert.equal(body.intent.type, "split");
      assert.equal(body.intent.amount, 900);
      assert.equal(body.intent.people, 3);
      assert.equal(received.length, 1);
      assert.equal(received[0].model, "gpt-6-luna");
      assert.equal(received[0].reasoning?.effort, "none");
      assert.equal(received[0].response_format.json_schema.strict, true);
      assert.equal(
        received[0].response_format.json_schema.schema.additionalProperties,
        false,
      );
      const userText = received[0].messages
        .map((message) =>
          typeof message.content === "string" ? message.content : "",
        )
        .join("\n");
      assert.match(userText, /friends to N only/i);
      assert.doesNotMatch(
        userText,
        /budget\s*[:=]\s*\d|spend(?:ing)?\s*history\s*[:=]/i,
      );
    },
  );
});

test("POST /api/ask normalizes direct split people, comparison operands, and save weeks", async () => {
  const replies = [
    validIntent({ type: "split", amount: 900, people: 4 }),
    validIntent({ type: "compare", amount: null, a: 350, b: 420 }),
    validIntent({ type: "save", amount: 3_000, weeks: 6 }),
  ];
  await withServer(
    async () => completion(replies.shift()),
    async (base) => {
      const split = await post(base, "/api/ask", {
        question: "Split ₹900 between 4",
        language: "en",
      });
      assert.equal(split.status, 200);
      assert.deepEqual((await split.json()).intent, {
        type: "split",
        amount: 900,
        people: 4,
      });

      const compare = await post(base, "/api/ask", {
        question: "Compare ₹350 and ₹420",
        language: "en",
      });
      assert.equal(compare.status, 200);
      assert.deepEqual((await compare.json()).intent, {
        type: "compare",
        a: 350,
        b: 420,
      });

      const save = await post(base, "/api/ask", {
        question: "Save ₹3,000 in 6 weeks",
        language: "en",
      });
      assert.equal(save.status, 200);
      assert.deepEqual((await save.json()).intent, {
        type: "save",
        amount: 3_000,
        weeks: 6,
      });
    },
  );
});

test("POST /api/ask returns a canonical unknown intent and rejects invalid requests before AI", async () => {
  let calls = 0;
  await withServer(
    async () => {
      calls += 1;
      return completion(validIntent({ type: "unknown", amount: null }));
    },
    async (base) => {
      const badBody = await post(base, "/api/ask", {
        question: "",
        language: "en",
        budget: 500,
      });
      assert.equal(badBody.status, 400);
      assertNoStore(badBody);
      assert.match((await badBody.json()).error, /invalid|question/i);
      assert.equal(calls, 0);

      const response = await post(base, "/api/ask", {
        question: "Help me",
        language: "ml",
      });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).intent.type, "unknown");
      assert.equal(calls, 1);
    },
  );
});

test("POST /api/ask rejects a malformed or out-of-bounds model object safely", async () => {
  await withServer(
    async () => completion(validIntent({ amount: -1 })),
    async (base) => {
      const response = await post(base, "/api/ask", {
        question: "How much?",
        language: "en",
      });
      assert.equal(response.status, 502);
      assertNoStore(response);
      const error = await response.json();
      assert.doesNotMatch(JSON.stringify(error), /How much|Bearer|token/i);
    },
  );
});

test("structured empty output retries once without response_format", async () => {
  const calls = [];
  await withServer(
    async (payload) => {
      calls.push(payload);
      return calls.length === 1
        ? { choices: [{ message: { content: null } }] }
        : completion(validIntent());
    },
    async (base) => {
      const response = await post(base, "/api/ask", {
        question: "What is ₹480?",
        language: "en",
      });
      assert.equal(response.status, 200);
      assert.equal(calls.length, 2);
      assert.ok(calls[0].response_format);
      assert.equal(Object.hasOwn(calls[1], "response_format"), false);
    },
  );
});

test("POST /api/scan rejects malformed or unsupported data URLs clearly before calling AI", async () => {
  let calls = 0;
  await withServer(
    async () => {
      calls += 1;
      return completion(validScan({ kind: "price_tag", amount: 120 }));
    },
    async (base) => {
      for (const image of [
        "data:image/gif;base64,R0lGODlh",
        "data:image/jpeg;base64,not-valid-base64",
      ]) {
        const response = await post(base, "/api/scan", {
          image,
          context: "price",
        });
        assert.equal(response.status, 400);
        assertNoStore(response);
        assert.match((await response.json()).error, /JPEG, PNG, or WebP.*10 MB/i);
      }
      assert.equal(calls, 0);
    },
  );
});

test("POST /api/scan accepts exactly 10 MiB and rejects 10 MiB plus one byte before AI", async () => {
  let calls = 0;
  await withServer(
    async () => {
      calls += 1;
      return completion(validScan());
    },
    async (base) => {
      const accepted = await post(base, "/api/scan", {
        image: jpegDataUrl(MAX_IMAGE_BYTES),
        context: "price",
      });
      assert.equal(accepted.status, 200);
      assertNoStore(accepted);
      assert.deepEqual(await accepted.json(), {
        kind: "bill",
        amount: 480,
        final_amount: 480,
        currency: "INR",
        confidence: 0.9,
        candidates: [],
        amounts: [],
      });
      assert.equal(calls, 1);

      const tooLarge = await post(base, "/api/scan", {
        image: jpegDataUrl(MAX_IMAGE_BYTES + 1),
        context: "price",
      });
      assert.equal(tooLarge.status, 413);
      assertNoStore(tooLarge);
      assert.equal(
        (await tooLarge.json()).error,
        "Image is larger than 10 MB. Please choose a smaller photo.",
      );
      assert.equal(calls, 1);
    },
  );
});

test("API parser limit returns a clear 413 without calling AI", async () => {
  let calls = 0;
  await withServer(
    async () => {
      calls += 1;
      return completion(validScan());
    },
    async (base) => {
      const response = await post(base, "/api/scan", {
        image: `data:image/jpeg;base64,${"A".repeat(17 * 1024 * 1024)}`,
        context: "price",
      });
      assert.equal(response.status, 413);
      assertNoStore(response);
      assert.equal(
        (await response.json()).error,
        "Image is larger than 10 MB or the request exceeds the 16 MB upload limit. Please choose a smaller photo.",
      );
      assert.equal(calls, 0);
    },
  );
});

test("strict scan schema requires bounded exact amount and candidate structures", async () => {
  assert.equal(SCAN_SCHEMA.additionalProperties, false);
  assert.deepEqual(SCAN_SCHEMA.required, [
    "kind",
    "amount",
    "final_amount",
    "currency",
    "confidence",
    "candidates",
    "amounts",
  ]);
  assert.deepEqual(SCAN_SCHEMA.properties.kind.enum, [
    "bill",
    "price_tag",
    "upi_screen",
    "unknown",
  ]);
  assert.equal(SCAN_SCHEMA.properties.candidates.maxItems, 12);
  assert.equal(SCAN_SCHEMA.properties.amounts.maxItems, 40);
  for (const rows of ["candidates", "amounts"]) {
    const item = SCAN_SCHEMA.properties[rows].items;
    assert.deepEqual(item.required, ["label", "amount"]);
    assert.equal(item.additionalProperties, false);
    assert.equal(item.properties.label.maxLength, 80);
  }
});

test("POST /api/scan extracts bill amounts with labeled candidates and returns final total alias", async () => {
  const received = [];
  const result = validScan({
    kind: "bill",
    amount: 180.5,
    confidence: 0.94,
    candidates: [{ label: "Grand Total", amount: 180.5 }],
    amounts: [
      { label: "Subtotal", amount: 150 },
      { label: "GST", amount: 30.5 },
      { label: "Grand Total", amount: 180.5 },
    ],
  });
  await withServer(
    async (payload) => {
      received.push(payload);
      return completion(result);
    },
    async (base) => {
      const response = await post(base, "/api/scan", {
        image: samplePng,
        context: "price",
      });
      assert.equal(response.status, 200);
      assertNoStore(response);
      assert.deepEqual(await response.json(), {
        kind: "bill",
        amount: 180.5,
        final_amount: 180.5,
        currency: "INR",
        confidence: 0.94,
        candidates: [{ label: "Grand Total", amount: 180.5 }],
        amounts: [
          { label: "Subtotal", amount: 150 },
          { label: "GST", amount: 30.5 },
          { label: "Grand Total", amount: 180.5 },
        ],
      });
      assert.equal(received[0].model, "gemini-3.8-flash");
      assert.equal(received[0].max_tokens, 2_000);
      assert.equal(received[0].response_format.json_schema.strict, true);
      assert.equal(received[0].response_format.json_schema.schema.additionalProperties, false);
      const prompt = received[0].messages[0].content[0].text;
      for (const phrase of [
        "every readable monetary amount",
        "Rs., ₹, INR",
        "phone numbers, GSTINs",
        "Grand Total, Net Amount, Amount Payable, To Pay, Bill Amount",
        "after GST and round off",
        "largest plausible amount near the bottom",
        "empty amounts and candidates",
      ]) assert.ok(prompt.includes(phrase), `missing prompt guidance: ${phrase}`);
      assert.equal(received[0].messages[0].content[1].image_url.detail, "high");
      assert.match(
        received[0].messages[0].content[1].image_url.url,
        /^data:image\/png;base64,/,
      );
    },
  );
});

test("UPI scan preserves visible amount semantics and low-detail behavior with empty arrays", async () => {
  const received = [];
  await withServer(
    async (payload) => {
      received.push(payload);
      return completion(
        validScan({
          kind: "upi_screen",
          amount: 500,
          candidates: [],
          amounts: [],
        }),
      );
    },
    async (base) => {
      const response = await post(base, "/api/scan", {
        image: samplePng,
        context: "upi",
      });
      assert.equal(response.status, 200);
      assertNoStore(response);
      assert.deepEqual(await response.json(), {
        kind: "upi_screen",
        amount: 500,
        final_amount: 500,
        currency: "INR",
        confidence: 0.9,
        candidates: [],
        amounts: [],
      });
      const prompt = received[0].messages[0].content[0].text;
      assert.match(prompt, /Do not decide whether the recipient or payment is legitimate/i);
      assert.match(prompt, /final_amount equal to amount/i);
      assert.equal(received[0].messages[0].content[1].image_url.detail, "low");
    },
  );
});

test("POST /api/scan rejects bad bounds, paise precision, keys, and label/count limits", async () => {
  const invalidResults = [
    validScan({ currency: "USD" }),
    validScan({ confidence: 1.1 }),
    validScan({ amount: 1.234 }),
    validScan({ amount: 10_000_001 }),
    validScan({ amount: null, final_amount: 5 }),
    validScan({ amounts: [{ label: "x".repeat(81), amount: 3 }] }),
    validScan({
      candidates: Array.from({ length: 13 }, (_, index) => ({
        label: `total ${index}`,
        amount: 1,
      })),
    }),
    validScan({ amounts: [{ label: "Total", amount: 1, extra: true }] }),
    validScan({ unknown_key: true }),
    validScan({
      kind: "upi_screen",
      candidates: [{ label: "Amount", amount: 500 }],
      amounts: [],
    }),
  ];
  let index = 0;
  await withServer(
    async () => completion(invalidResults[index++]),
    async (base) => {
      for (const _result of invalidResults) {
        const response = await post(base, "/api/scan", {
          image: samplePng,
          context: "price",
        });
        assert.equal(response.status, 502);
        assertNoStore(response);
        assert.match((await response.json()).error, /INR amount|unavailable/i);
      }
      assert.equal(index, invalidResults.length);
    },
  );
});

test("AI failures become generic errors and API health is no-store", async () => {
  await withServer(
    async () => {
      throw new Error("secret bearer key and private question");
    },
    async (base) => {
      const health = await fetch(`${base}/api/health`);
      assert.equal(health.status, 200);
      assertNoStore(health);
      assert.deepEqual(await health.json(), { status: "ok" });

      const response = await post(base, "/api/ask", {
        question: "private question",
        language: "en",
      });
      assert.equal(response.status, 502);
      assertNoStore(response);
      const text = await response.text();
      assert.doesNotMatch(text, /secret bearer key|private question/i);
    },
  );
});

test("in-memory rate limiting bounds requests per client", async () => {
  let calls = 0;
  await withServer(
    async () => {
      calls += 1;
      return completion(validIntent());
    },
    async (base) => {
      const body = { question: "Price ₹480", language: "en" };
      for (let index = 0; index < 30; index += 1) {
        const response = await post(base, "/api/ask", body);
        assert.equal(response.status, 200);
      }
      const limited = await post(base, "/api/ask", body);
      assert.equal(limited.status, 429);
      assert.ok(Number(limited.headers.get("retry-after")) > 0);
      assertNoStore(limited);
      assert.equal(calls, 30);
    },
  );
});
