import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { authenticate } from "../middleware/auth.js";

const router = Router();

// GET /api/audit-logs
router.get("/", authenticate, async (_req, res) => {
  try {
    const logs = await prisma.audit_logs.findMany({
      orderBy: { created_at: "desc" },
      take: 100,
    });

    const formatted = logs.map((l) => ({
      id: l.id,
      userId: l.user_id,
      action: l.action,
      entity: l.entity,
      entityId: l.entity_id,
      detail: l.detail,
      createdAt: l.created_at.toISOString(),
    }));

    res.json(formatted);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
