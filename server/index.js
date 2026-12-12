import path from "node:path";
import { createServer as createHttpServer } from "node:http";
import { fileURLToPath, pathToFileURL } from "node:url";
import express from "express";
import { createApp } from "./app.js";

const serverDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(serverDir, "..");

export async function startServer({ env = process.env } = {}) {
  const app = createApp();
  const server = createHttpServer(app);
  let vite;
  if (env.NODE_ENV === "production" || process.argv.includes("--production")) {
    const dist = path.join(projectRoot, "dist");
    app.use(express.static(dist, { index: false, fallthrough: true }));
    app.use((req, res, next) => {
      if (req.path === "/api" || req.path.startsWith("/api/")) return next();
      res.sendFile(path.join(dist, "index.html"), (error) => {
        if (error) next(error);
      });
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    vite = await createViteServer({
      configFile: false,
      root: projectRoot,
      appType: "spa",
      server: { middlewareMode: true, hmr: { server } },
    });
    app.use(vite.middlewares);
  }

  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new Error("PORT must be a valid TCP port.");
  }
  await new Promise((resolve, reject) => {
    const onError = (error) => reject(error);
    server.once("error", onError);
    server.listen(port, "0.0.0.0", () => {
      server.off("error", onError);
      resolve();
    });
  });
  server.once("close", () => {
    if (vite) void vite.close().catch(() => {});
  });
  return server;
}

async function run() {
  const server = await startServer();
  const address = server.address();
  process.stdout.write(
    `Countless listening on 0.0.0.0:${typeof address === "object" ? address.port : address}\n`,
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  run().catch(() => {
    process.stderr.write("Countless server failed to start.\n");
    process.exitCode = 1;
  });
}
