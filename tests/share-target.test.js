import test from "node:test";
import assert from "node:assert/strict";
import { File } from "node:buffer";
import { randomUUID } from "node:crypto";
import { MessageChannel } from "node:worker_threads";
import { installShareTarget } from "../scripts/share-target-worker.js";

const origin = "https://countless.test";
const maxBytes = 4 * 1024 * 1024;

function makeScope() {
  const listeners = new Map();
  const clients = new Map();
  const timers = new Map();
  let now = 0;
  let nextTimer = 1;
  let forwarded = 0;
  const scope = {
    location: { origin },
    crypto: { randomUUID },
    clients: {
      get: async (id) => clients.get(id) || null,
    },
    fetch: () => {
      forwarded += 1;
      throw new Error("Share requests must never be forwarded");
    },
    addEventListener(type, listener) {
      const list = listeners.get(type) || [];
      list.push(listener);
      listeners.set(type, list);
    },
    setTimeout(callback, delay) {
      const id = nextTimer++;
      timers.set(id, { at: now + delay, callback });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    addClient(id, url) {
      const client = { id, type: "window", url };
      clients.set(id, client);
      return client;
    },
    dispatchFetch(request) {
      let response;
      const waits = [];
      const event = {
        request,
        respondWith(value) {
          assert.equal(response, undefined, "respondWith called only once");
          response = Promise.resolve(value);
        },
        waitUntil(value) {
          waits.push(value);
        },
      };
      for (const listener of listeners.get("fetch") || []) listener(event);
      return { response, waits };
    },
    dispatchShare(client, token) {
      const channel = new MessageChannel();
      const received = new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error("Timed out waiting for the share port")),
          1_000,
        );
        channel.port1.once("message", (message) => {
          clearTimeout(timeout);
          resolve(message);
        });
      });
      const waits = [];
      const event = {
        data: { type: "COUNTLESS_SHARE_REQUEST", token },
        ports: [channel.port2],
        source: client,
        waitUntil(value) {
          waits.push(value);
        },
      };
      for (const listener of listeners.get("message") || []) listener(event);
      return {
        received,
        waits,
        close() {
          channel.port1.close();
          channel.port2.close();
        },
      };
    },
    advance(ms) {
      now += ms;
      let due;
      do {
        due = [...timers.entries()]
          .filter(([, timer]) => timer.at <= now)
          .sort((a, b) => a[1].at - b[1].at);
        if (due.length) {
          const [id, timer] = due[0];
          timers.delete(id);
          timer.callback();
        }
      } while (due.length);
    },
    get forwarded() {
      return forwarded;
    },
    get timerCount() {
      return timers.size;
    },
  };
  Object.defineProperties(scope, {
    caches: { get() { throw new Error("Cache storage must not be accessed"); } },
    indexedDB: { get() { throw new Error("IndexedDB must not be accessed"); } },
    localStorage: { get() { throw new Error("Storage must not be accessed"); } },
  });
  installShareTarget(scope);
  return scope;
}

function imageFile(name = "receipt.png", type = "image/png", size = 8) {
  return new File([new Uint8Array(size)], name, { type });
}

function formRequest(entries, { contentType } = {}) {
  const form = new FormData();
  for (const [name, value] of entries) {
    if (typeof value === "string") form.append(name, value);
    else form.append(name, value, value.name);
  }
  const request = new Request(`${origin}/share-target`, {
    method: "POST",
    body: form,
  });
  if (!contentType) return request;
  return new Request(request.url, {
    method: "POST",
    headers: { "content-type": contentType },
    body: request.body,
    duplex: "half",
  });
}

async function submit(scope, request) {
  const dispatch = scope.dispatchFetch(request);
  assert.ok(dispatch.response, "matching request is handled by respondWith");
  assert.equal(dispatch.waits.length, 1, "waitUntil is registered synchronously");
  const response = await dispatch.response;
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const location = response.headers.get("location");
  assert.match(location, /^\/?\?share=[0-9a-f-]+$/i);
  const token = new URL(location, origin).searchParams.get("share");
  return { token, lifetime: dispatch.waits[0], response };
}

async function consume(scope, client, token) {
  const dispatch = scope.dispatchShare(client, token);
  assert.equal(dispatch.waits.length, 1, "message handler extends event lifetime");
  try {
    const result = await dispatch.received;
    await Promise.all(dispatch.waits);
    return result;
  } finally {
    dispatch.close();
  }
}

function clientFor(scope, token, id = randomUUID()) {
  return scope.addClient(id, `${origin}/?share=${encodeURIComponent(token)}`);
}

function assertErrorMessage(message, error) {
  assert.deepEqual(message, {
    type: "COUNTLESS_SHARE_RECEIVED",
    error,
  });
}

test("POST /share-target redirects without payload and transfers one image once via MessageChannel", async () => {
  const scope = makeScope();
  const file = imageFile("private-receipt.png", "image/png", 37);
  const pending = await submit(scope, formRequest([["image", file]]));
  assert.doesNotMatch(pending.response.headers.get("location"), /private-receipt|image|receipt/i);
  assert.equal(scope.forwarded, 0);
  assert.equal(scope.timerCount, 1);

  let lifetimeSettled = false;
  pending.lifetime.then(() => { lifetimeSettled = true; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(lifetimeSettled, false, "the worker stays alive while the share is pending");

  const client = clientFor(scope, pending.token);
  const received = await consume(scope, client, pending.token);
  assert.equal(received.type, "COUNTLESS_SHARE_RECEIVED");
  assert.ok(received.file instanceof Blob);
  assert.equal(received.file.type, "image/png");
  assert.equal(received.file.size, 37);
  assert.deepEqual(new Uint8Array(await received.file.arrayBuffer()), new Uint8Array(37));
  assert.equal(scope.timerCount, 0);
  await pending.lifetime;
  assert.equal(lifetimeSettled, true);

  assertErrorMessage(await consume(scope, client, pending.token), "share_unavailable");
  assert.equal(scope.forwarded, 0);
});

test("accepts only one nonempty supported image File up to and including 4 MiB", async () => {
  const scope = makeScope();
  const cases = [
    imageFile("a.png", "image/png", 1),
    imageFile("b.jpg", "image/jpeg", 2),
    imageFile("c.webp", "image/webp", 3),
    imageFile("limit.png", "image/png", maxBytes),
  ];
  for (const file of cases) {
    const pending = await submit(scope, formRequest([["image", file]]));
    const result = await consume(scope, clientFor(scope, pending.token), pending.token);
    assert.ok(result.file instanceof Blob);
    assert.equal(result.file.size, file.size);
    assert.equal(result.file.type, file.type);
  }
  assert.equal(scope.forwarded, 0);
});

test("invalid count, field, MIME type, size, and malformed multipart become generic one-shot errors", async () => {
  const scope = makeScope();
  const cases = [
    {
      name: "no file",
      request: formRequest([["note", "not an image"]]),
      error: "shared_image_only",
    },
    {
      name: "wrong field",
      request: formRequest([["photo", imageFile()]]),
      error: "shared_image_only",
    },
    {
      name: "multiple files",
      request: formRequest([
        ["image", imageFile("one.png")],
        ["image", imageFile("two.png")],
      ]),
      error: "shared_image_only",
    },
    {
      name: "extra text field",
      request: formRequest([["image", imageFile()], ["caption", "private"]]),
      error: "shared_image_only",
    },
    {
      name: "unsupported MIME type",
      request: formRequest([["image", imageFile("x.gif", "image/gif")]]),
      error: "shared_image_only",
    },
    {
      name: "empty file",
      request: formRequest([["image", imageFile("empty.png", "image/png", 0)]]),
      error: "photo_size",
    },
    {
      name: "oversized file",
      request: formRequest([["image", imageFile("large.png", "image/png", maxBytes + 1)]]),
      error: "photo_size",
    },
    {
      name: "malformed multipart content type",
      request: formRequest([["image", imageFile()]], { contentType: "application/octet-stream" }),
      error: "shared_image_only",
    },
  ];

  for (const item of cases) {
    const pending = await submit(scope, item.request);
    const result = await consume(scope, clientFor(scope, pending.token), pending.token);
    assertErrorMessage(result, item.error, item.name);
    assertErrorMessage(
      await consume(scope, clientFor(scope, pending.token), pending.token),
      "share_unavailable",
    );
  }
  assert.equal(scope.forwarded, 0);
  assert.equal(scope.timerCount, 0);
});

test("concurrent tokens stay isolated, wrong clients get no file, and valid clients consume their own token", async () => {
  const scope = makeScope();
  const firstFile = imageFile("first.png", "image/png", 11);
  const secondFile = imageFile("second.webp", "image/webp", 29);
  const first = await submit(scope, formRequest([["image", firstFile]]));
  const second = await submit(scope, formRequest([["image", secondFile]]));
  assert.notEqual(first.token, second.token);

  const firstClient = clientFor(scope, first.token, "first-window");
  const secondClient = clientFor(scope, second.token, "second-window");
  assertErrorMessage(
    await consume(scope, secondClient, first.token),
    "share_unavailable",
  );

  const resultSecond = await consume(scope, secondClient, second.token);
  assert.ok(resultSecond.file instanceof Blob);
  assert.equal(resultSecond.file.type, "image/webp");
  assert.equal(resultSecond.file.size, 29);
  const resultFirst = await consume(scope, firstClient, first.token);
  assert.ok(resultFirst.file instanceof Blob);
  assert.equal(resultFirst.file.type, "image/png");
  assert.equal(resultFirst.file.size, 11);
  assert.equal(scope.forwarded, 0);
});

test("entries expire after 120 seconds, release their lifetime, and cannot be retrieved later", async () => {
  const scope = makeScope();
  const pending = await submit(scope, formRequest([["image", imageFile()]]));
  const client = clientFor(scope, pending.token);
  assert.equal(scope.timerCount, 1);
  scope.advance(119_999);
  assert.equal(scope.timerCount, 1);
  scope.advance(1);
  assert.equal(scope.timerCount, 0);
  await pending.lifetime;
  assertErrorMessage(await consume(scope, client, pending.token), "share_unavailable");
});

test("pending entries are bounded to three and eviction releases the oldest entry", async () => {
  const scope = makeScope();
  const entries = [];
  for (let index = 0; index < 4; index += 1) {
    entries.push(await submit(scope, formRequest([["image", imageFile(`${index}.png`)]])));
  }
  assert.equal(scope.timerCount, 3);
  await entries[0].lifetime;
  assertErrorMessage(
    await consume(scope, clientFor(scope, entries[0].token), entries[0].token),
    "share_unavailable",
  );
  for (const entry of entries.slice(1)) {
    const result = await consume(scope, clientFor(scope, entry.token), entry.token);
    assert.ok(result.file instanceof Blob);
  }
  assert.equal(scope.timerCount, 0);
});

test("unrelated GETs, other paths, and cross-origin POSTs are ignored", () => {
  const scope = makeScope();
  const requests = [
    new Request(`${origin}/share-target`, { method: "GET" }),
    new Request(`${origin}/elsewhere`, { method: "POST", body: "ignored" }),
    new Request("https://elsewhere.test/share-target", { method: "POST", body: "ignored" }),
  ];
  for (const request of requests) {
    const dispatch = scope.dispatchFetch(request);
    assert.equal(dispatch.response, undefined);
    assert.equal(dispatch.waits.length, 0);
  }
  assert.equal(scope.forwarded, 0);
  assert.equal(scope.timerCount, 0);
});
