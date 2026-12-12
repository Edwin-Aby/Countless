const MAX_TIMEOUT_MS = 40_000;

export const INTENT_MODEL = "gpt-6-luna";
export const SCAN_MODEL = "gemini-3.8-flash";

export const OPERAND_SCHEMA = Object.freeze({
  type: "object",
  properties: {
    type: {
      type: "string",
      enum: ["split", "afford", "price", "compare", "save", "unknown"],
    },
    amount: { type: ["number", "null"], minimum: 0, maximum: 10_000_000 },
    friends: { type: ["integer", "null"], minimum: 1, maximum: 99 },
    people: { type: ["integer", "null"], minimum: 2, maximum: 100 },
    a: { type: ["number", "null"], minimum: 0, maximum: 10_000_000 },
    b: { type: ["number", "null"], minimum: 0, maximum: 10_000_000 },
    weeks: { type: ["integer", "null"], minimum: 1, maximum: 520 },
  },
  required: ["type", "amount", "friends", "people", "a", "b", "weeks"],
  additionalProperties: false,
});

export const SCAN_SCHEMA = Object.freeze({
  type: "object",
  properties: {
    kind: {
      type: "string",
      enum: ["bill", "price_tag", "upi_screen", "unknown"],
    },
    amount: { type: ["number", "null"], minimum: 0, maximum: 10_000_000 },
    final_amount: {
      type: ["number", "null"],
      minimum: 0,
      maximum: 10_000_000,
    },
    currency: { type: "string", enum: ["INR"] },
    confidence: { type: "number", minimum: 0, maximum: 1 },
    candidates: {
      type: "array",
      maxItems: 12,
      items: {
        type: "object",
        properties: {
          label: { type: "string", minLength: 1, maxLength: 80 },
          amount: { type: "number", minimum: 0, maximum: 10_000_000 },
        },
        required: ["label", "amount"],
        additionalProperties: false,
      },
    },
    amounts: {
      type: "array",
      maxItems: 40,
      items: {
        type: "object",
        properties: {
          label: { type: "string", minLength: 1, maxLength: 80 },
          amount: { type: "number", minimum: 0, maximum: 10_000_000 },
        },
        required: ["label", "amount"],
        additionalProperties: false,
      },
    },
  },
  required: [
    "kind",
    "amount",
    "final_amount",
    "currency",
    "confidence",
    "candidates",
    "amounts",
  ],
  additionalProperties: false,
});

export function schemaFormat(name, schema) {
  return {
    type: "json_schema",
    json_schema: { name, strict: true, schema },
  };
}

/**
 * The returned function makes one provider request and returns the raw
 * OpenAI-compatible completion object. Credentials are resolved at call time,
 * never included in errors, and are not exposed to browser code.
 */
export function createPlatformCompleter({
  fetchImpl = globalThis.fetch,
  env = process.env,
} = {}) {
  return async function complete(payload) {
    const base = env.MANUS_API_URL || env.BUILT_IN_FORGE_API_URL;
    const key = env.MANUS_API_KEY || env.BUILT_IN_FORGE_API_KEY;
    if (!base || !key) throw new Error("AI service is not configured.");

    let parsedBase;
    try {
      parsedBase = new URL(base);
    } catch {
      throw new Error("AI service is not configured.");
    }
    if (!["http:", "https:"].includes(parsedBase.protocol)) {
      throw new Error("AI service is not configured.");
    }
    const basePath = parsedBase.pathname.replace(/\/+$/, "");
    const endpoint = `${parsedBase.origin}${basePath.endsWith("/v1") ? basePath : `${basePath}/v1`}/chat/completions`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), MAX_TIMEOUT_MS);
    try {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      let body;
      try {
        body = await response.json();
      } catch {
        throw new Error("AI service returned an invalid response.");
      }
      if (!response.ok || body?.error) {
        throw new Error("AI service could not complete this request.");
      }
      return body;
    } catch (error) {
      if (error?.name === "AbortError")
        throw new Error("AI service timed out.");
      if (error instanceof TypeError)
        throw new Error("AI service is unavailable.");
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };
}

export const completeWithPlatform = createPlatformCompleter();

export function completionText(response) {
  if (!response || typeof response !== "object" || Array.isArray(response)) {
    throw new Error("AI service returned an invalid response.");
  }
  if (response.error)
    throw new Error("AI service could not complete this request.");
  const content = response.choices?.[0]?.message?.content;
  return typeof content === "string" ? content.trim() : "";
}

/** Parse only JSON objects, tolerating the common fenced/object-wrapped forms. */
export function parseJsonObject(text) {
  if (typeof text !== "string" || !text.trim())
    throw new Error("AI returned no usable result.");
  let candidate = text.trim();
  const fenced = candidate.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced) candidate = fenced[1].trim();
  try {
    const result = JSON.parse(candidate);
    if (result && typeof result === "object" && !Array.isArray(result))
      return result;
  } catch {
    const first = candidate.indexOf("{");
    const last = candidate.lastIndexOf("}");
    if (first >= 0 && last > first) {
      try {
        const result = JSON.parse(candidate.slice(first, last + 1));
        if (result && typeof result === "object" && !Array.isArray(result))
          return result;
      } catch {
        // Fall through to a generic, non-sensitive error.
      }
    }
  }
  throw new Error("AI returned an invalid result.");
}

/**
 * Retry once only when a structured completion has no text, removing the
 * response_format on the retry as required by the platform LLM contract.
 */
export async function structuredCompletion(
  payload,
  complete = completeWithPlatform,
) {
  let response = await complete(payload);
  let text = completionText(response);
  if (!text) {
    const retryPayload = { ...payload };
    delete retryPayload.response_format;
    response = await complete(retryPayload);
    text = completionText(response);
  }
  return parseJsonObject(text);
}
