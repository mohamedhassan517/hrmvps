import "dotenv/config";
import express from "express";
import cors from "cors";
import { authenticate, requirePasswordChanged } from "./lib/auth";
import { errorHandler } from "./lib/http";
import { accountingRouter } from "./routes/accounting";
import { authRouter } from "./routes/auth";
import { hrRouter } from "./routes/hr";
import { salesRouter } from "./routes/sales";
import { installmentsRouter, projectsRouter } from "./routes/projects";
import { usersRouter } from "./routes/users";

export function createServer() {
  const app = express();
  app.disable("x-powered-by");
  // One reverse proxy (nginx/Traefik) sits in front, so req.ip is the real client.
  app.set("trust proxy", 1);
  // The web app is same-origin. Set CORS_ORIGIN only for a separately hosted client.
  if (process.env.CORS_ORIGIN) app.use(cors({ origin: process.env.CORS_ORIGIN.split(",") }));
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Referrer-Policy", "same-origin");
    next();
  });
  app.use(express.json({ limit: "100kb" }));

  app.get("/health", (_req, res) => void res.json({ status: "ok" }));

  app.use("/api/auth", authRouter());
  const signedIn = [authenticate, requirePasswordChanged];
  app.use("/api/users", ...signedIn, usersRouter());
  app.use("/api/accounting", ...signedIn, accountingRouter());
  app.use("/api/projects", ...signedIn, projectsRouter());
  app.use("/api/installments", ...signedIn, installmentsRouter());

  app.use("/api/sales", ...signedIn, salesRouter());
  app.use("/api/hr", ...signedIn, hrRouter());

  app.use("/api", (_req, res) => void res.status(404).json({ error: "Not found" }));
  app.use(errorHandler);
  return app;
}
