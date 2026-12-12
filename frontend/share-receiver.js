// Shared screenshots exist in memory only. The URL contains a one-use random token, never an image.
export function requestSharedImage(token) {
  return new Promise((resolve, reject) => {
    if (!token || !navigator.serviceWorker || typeof MessageChannel === "undefined") {
      reject(new Error("share_unavailable"));
      return;
    }
    let channel = null,
      finished = false;
    const finish = (error, data) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      channel?.port1.close();
      channel?.port2.close();
      channel = null;
      if (error) reject(new Error("share_unavailable"));
      else resolve(data);
    };
    const timer = setTimeout(() => finish(true), 8000);
    const send = (worker) => {
      if (finished) return;
      if (!worker) return finish(true);
      try {
        channel = new MessageChannel();
        channel.port1.onmessage = (event) => {
          if (event.data?.type !== "COUNTLESS_SHARE_RECEIVED") return finish(true);
          finish(false, event.data);
        };
        channel.port1.onmessageerror = () => finish(true);
        worker.postMessage(
          { type: "COUNTLESS_SHARE_REQUEST", token },
          [channel.port2],
        );
      } catch {
        finish(true);
      }
    };
    if (navigator.serviceWorker.controller) send(navigator.serviceWorker.controller);
    else navigator.serviceWorker.ready.then((registration) => send(registration.active)).catch(() => finish(true));
  });
}
