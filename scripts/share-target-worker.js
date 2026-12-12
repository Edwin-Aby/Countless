export function installShareTarget(scope) {
  const endpoint = "/share-target";
  const maxBytes = 4 * 1024 * 1024;
  const ttlMs = 120_000;
  const maxPending = 3;
  const allowedTypes = new Set(["image/png", "image/jpeg", "image/webp"]);
  const pending = new Map();
  let nextGeneration = 1;
  const schedule =
    typeof scope.setTimeout === "function"
      ? scope.setTimeout.bind(scope)
      : globalThis.setTimeout.bind(globalThis);
  const cancel =
    typeof scope.clearTimeout === "function"
      ? scope.clearTimeout.bind(scope)
      : globalThis.clearTimeout.bind(globalThis);

  function release(token, expectedGeneration) {
    const entry = pending.get(token);
    if (!entry || (expectedGeneration !== undefined && entry.generation !== expectedGeneration)) return;
    pending.delete(token);
    if (entry.timer !== null) cancel(entry.timer);
    entry.timer = null;
    entry.file = null;
    entry.error = null;
    const finish = entry.finish;
    entry.finish = null;
    if (finish) finish();
  }

  function save(payload, finish) {
    const cryptoApi = scope.crypto || globalThis.crypto;
    if (!cryptoApi || typeof cryptoApi.randomUUID !== "function") {
      finish();
      throw new Error("Secure token generation is unavailable");
    }

    let token = cryptoApi.randomUUID();
    while (pending.has(token)) token = cryptoApi.randomUUID();

    while (pending.size >= maxPending) {
      const oldestToken = pending.keys().next().value;
      release(oldestToken);
    }

    const generation = nextGeneration++;
    const entry = {
      generation,
      file: payload.file || null,
      error: payload.error || null,
      timer: null,
      finish,
    };
    pending.set(token, entry);
    try {
      entry.timer = schedule(() => release(token, generation), ttlMs);
    } catch (error) {
      release(token, generation);
      throw error;
    }
    return token;
  }

  function redirect(token) {
    return new Response(null, {
      status: 303,
      headers: {
        Location: `/?share=${encodeURIComponent(token)}`,
        "Cache-Control": "no-store",
      },
    });
  }

  async function receive(request, finish) {
    let payload = { error: "shared_image_only" };
    try {
      const contentType = request.headers.get("content-type") || "";
      if (/^\s*multipart\/form-data(?:\s*;|$)/i.test(contentType)) {
        const form = await request.formData();
        const fields = [...form.entries()];
        if (
          fields.length === 1 &&
          fields[0][0] === "image" &&
          typeof File === "function" &&
          fields[0][1] instanceof File
        ) {
          const file = fields[0][1];
          const type = file.type.toLowerCase();
          if (file.size === 0 || file.size > maxBytes) {
            payload = { error: "photo_size" };
          } else if (allowedTypes.has(type)) {
            payload = { file };
          }
        }
      }
    } catch {
      payload = { error: "shared_image_only" };
    }

    try {
      return redirect(save(payload, finish));
    } catch {
      finish();
      return new Response(null, {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      });
    }
  }

  function matchesClient(client, token) {
    if (!client || client.type !== "window" || typeof client.url !== "string") {
      return false;
    }
    try {
      const url = new URL(client.url);
      return (
        url.origin === scope.location.origin &&
        url.pathname === "/" &&
        url.searchParams.getAll("share").length === 1 &&
        url.searchParams.get("share") === token
      );
    } catch {
      return false;
    }
  }

  function reply(port, message) {
    if (!port) return;
    try {
      port.postMessage({ type: "COUNTLESS_SHARE_RECEIVED", ...message });
    } catch {
      // A disconnected caller cannot receive the handoff; do not retain it here.
    } finally {
      try {
        port.close();
      } catch {
        // The port may already have been closed by its caller.
      }
    }
  }

  scope.addEventListener("fetch", (event) => {
    let url;
    try {
      url = new URL(event.request.url);
    } catch {
      return;
    }
    if (
      event.request.method !== "POST" ||
      url.origin !== scope.location.origin ||
      url.pathname !== endpoint
    ) {
      return;
    }

    let finish;
    const lifetime = new Promise((resolve) => {
      finish = resolve;
    });
    event.waitUntil(lifetime);
    event.respondWith(receive(event.request, finish));
  });

  scope.addEventListener("message", (event) => {
    const data = event.data;
    if (!data || data.type !== "COUNTLESS_SHARE_REQUEST") return;
    const port = event.ports && event.ports[0];
    const token = typeof data.token === "string" ? data.token : "";

    const task = Promise.resolve().then(async () => {
      try {
        let client = event.source;
        if (
          !client ||
          client.type !== "window" ||
          typeof client.id !== "string" ||
          !matchesClient(client, token)
        ) {
          reply(port, { error: "share_unavailable" });
          return;
        }
        if (scope.clients && typeof scope.clients.get === "function") {
          client = await scope.clients.get(client.id);
          if (!client || client.id !== event.source.id || !matchesClient(client, token)) {
            reply(port, { error: "share_unavailable" });
            return;
          }
        }

        const entry = pending.get(token);
        if (!entry) {
          reply(port, { error: "share_unavailable" });
          return;
        }

        const result = entry.error
          ? { error: entry.error }
          : { file: entry.file };
        release(token, entry.generation);
        reply(port, result);
      } catch {
        reply(port, { error: "share_unavailable" });
      }
    });
    event.waitUntil(task);
  });
}
