import express from "express";
import path from "node:path";

export function serveStatic(app: express.Express) {
  const root = path.resolve(process.cwd(), "dist", "public");
  app.use(express.static(root, { setHeaders: res => res.setHeader("Cache-Control", "no-store, max-age=0") }));
  app.get("*", (_req, res) => { res.setHeader("Cache-Control", "no-store, max-age=0"); res.sendFile(path.join(root, "index.html")); });
}
