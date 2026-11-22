import "dotenv/config";
import express from "express";
import cors from "cors";
import authRoutes from "./routes/auth.routes.js";
import workspaceRoutes, { workspaceResources } from "./routes/workspace.routes.js";
import { prisma } from "./lib/prisma.js";

const app = express();
const origins = process.env.CORS_ORIGINS?.split(",").map((origin) => origin.trim()).filter(Boolean) ?? [];
if (origins.length) app.use(cors({ origin: origins }));
app.use(express.json({ limit: "512kb" }));

app.get("/api/health", async (_req, res) => {
  try {
    const settings = await prisma.system_settings.findUnique({ where: { id: 1 }, select: { id: true } });
    if (!settings) return res.status(503).json({ status: "unavailable", database: "schema_incomplete" });
    res.json({ status: "ok", database: "connected" });
  } catch {
    res.status(503).json({ status: "unavailable", database: "unavailable" });
  }
});

app.use("/api/auth", authRoutes);
app.use("/api/workspace", workspaceRoutes);
app.use("/api", workspaceResources);
app.use("/api", (_req, res) => res.status(404).json({ error: "ไม่พบ API" }));

export default app;
