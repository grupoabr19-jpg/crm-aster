import "dotenv/config";
import express from "express";
import { createServer } from "http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { serveStatic } from "./static";
import { saveEvolutionEvent } from "../conversations";
import { runReactivation } from "../operations";
import { radarFrontend } from "../radarFrontend";
import { geocodeDefaultOrganizationContactAddresses, geocodeDefaultOrganizationContacts } from "../contactGeocoding";
import { enrichPendingCnaes } from "../radarIntelligence";
import { getSystemHealth } from "./health";
import { auditMutation } from "./audit";
import { log } from "./logger";

async function startServer() {
  const app = express();
  const server = createServer(app);
  app.disable("x-powered-by");
  app.use((_req, res, next) => { res.setHeader("X-Content-Type-Options", "nosniff"); res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin"); res.setHeader("Permissions-Policy", "camera=(self), geolocation=(self), microphone=(self)"); next(); });
  app.use("/api/webhooks/evolution", express.text({ type: "*/*", limit: "10mb" }));
  // Configure body parser with larger size limit for file uploads
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
  app.get("/api/health", async (_req, res) => { const health=await getSystemHealth();res.status(health.status==="ok"?200:503).json(health); });
  app.post("/api/webhooks/evolution", async (req, res) => {
    try {
      const raw = typeof req.body === "string" ? req.body : JSON.stringify(req.body);
      const payloads = raw.split(/\n\n+/).map(chunk => {
        const dataLine = chunk.split("\n").find(line => line.startsWith("data:"));
        return dataLine ? dataLine.slice(5).trim() : chunk.trim();
      }).filter(Boolean);
      const results = [];
      let failed = 0;
      for (const payload of payloads) { try { results.push(await saveEvolutionEvent(JSON.parse(payload))); } catch (error) { failed += 1; log("error", "evolution.webhook_event_failed", { error }); } }
      if (failed > 0) return res.status(500).json({ error: "webhook processing failed", received: results.length, failed });
      res.status(200).json({ received: results.length });
    } catch (error) { log("error", "evolution.webhook_failed", { error }); res.status(500).json({ error: "webhook processing failed" }); }
  });
  app.use("/api/radar", radarFrontend);
  // tRPC API
  app.use(
    "/api/trpc",
    auditMutation,
    createExpressMiddleware({
      router: appRouter,
      createContext,
      onError({ error, path, req }) { const expected=error.code==="UNAUTHORIZED"||error.code==="FORBIDDEN"||error.code==="BAD_REQUEST";log(expected?"warn":"error", "trpc.request_failed", { path, method: req.method, code: error.code, message: error.message, ...(expected?{}:{ error }) }); },
    })
  );
  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    const loadDevVite = (0, eval)("(specifier) => import(specifier)") as (specifier: string) => Promise<typeof import("./vite")>;
    const { setupVite } = await loadDevVite("./vite.js");
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const port = Number(process.env.PORT || "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT");
  server.on("error", error => { log("error", "server.failed", { error }); process.exit(1); });
  server.listen(port, "0.0.0.0", () => {
    log("info", "server.listening", { port });
    void geocodeDefaultOrganizationContacts()
      .then(result => log("info", "contacts.geocoding", { result }))
      .catch(error => log("error", "contacts.geocoding_failed", { error }));
    const geocodeAddresses = () => {
      void geocodeDefaultOrganizationContactAddresses(50)
        .then(result => {
          log("info", "contacts.address_geocoding", { result });
          setTimeout(geocodeAddresses, result.processed > 0 ? 5_000 : 60 * 60 * 1000).unref();
        })
        .catch(error => {
          log("error", "contacts.address_geocoding_failed", { error });
          setTimeout(geocodeAddresses, 15 * 60 * 1000).unref();
        });
    };
    setTimeout(geocodeAddresses, 30_000).unref();
    const run = () => runReactivation(60).then(result => log("info", "reactivation.completed", { result })).catch(error => log("error", "reactivation.failed", { error }));
    run();
    setInterval(run, 60 * 60 * 1000).unref();
    const enrichCnaes = () => enrichPendingCnaes(20)
      .then(result => log("info", "cnae.enrichment", { result }))
      .catch(error => log("error", "cnae.enrichment_failed", { error }));
    setTimeout(enrichCnaes, 30_000).unref();
    setInterval(enrichCnaes, 15 * 60 * 1000).unref();
  });
}

process.on("unhandledRejection", error => log("error", "process.unhandled_rejection", { error }));
process.on("uncaughtException", error => { log("error", "process.uncaught_exception", { error }); process.exit(1); });
startServer().catch(error => { log("error", "server.start_failed", { error }); process.exit(1); });
