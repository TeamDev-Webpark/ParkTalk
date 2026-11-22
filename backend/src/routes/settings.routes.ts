import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { authenticate } from "../middleware/auth.js";

const router = Router();

// GET /api/settings
router.get("/", authenticate, async (_req, res) => {
  try {
    const settings = await prisma.system_settings.findUnique({
      where: { id: 1 },
    });
    if (!settings) {
      return res.status(404).json({ error: "Settings not found" });
    }

    res.json({
      companyName: settings.company_name,
      emailDomain: settings.email_domain,
      reminderHours: settings.reminder_hours,
      overdueRepeatHours: settings.overdue_repeat_hours,
      escalateAfterHours: settings.escalate_after_hours,
      emailEnabled: settings.email_enabled,
      workingHoursOnly: settings.working_hours_only,
      workStart: settings.work_start,
      workEnd: settings.work_end,
      permissions: settings.permissions,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// PATCH /api/settings
router.patch("/", authenticate, async (req, res) => {
  try {
    const {
      companyName,
      emailDomain,
      reminderHours,
      overdueRepeatHours,
      escalateAfterHours,
      emailEnabled,
      workingHoursOnly,
      workStart,
      workEnd,
      permissions,
    } = req.body;

    const data: any = {};
    if (companyName !== undefined) data.company_name = companyName;
    if (emailDomain !== undefined) data.email_domain = emailDomain;
    if (reminderHours !== undefined) data.reminder_hours = reminderHours;
    if (overdueRepeatHours !== undefined) data.overdue_repeat_hours = overdueRepeatHours;
    if (escalateAfterHours !== undefined) data.escalate_after_hours = escalateAfterHours;
    if (emailEnabled !== undefined) data.email_enabled = emailEnabled;
    if (workingHoursOnly !== undefined) data.working_hours_only = workingHoursOnly;
    if (workStart !== undefined) data.work_start = workStart;
    if (workEnd !== undefined) data.work_end = workEnd;
    if (permissions !== undefined) data.permissions = permissions;

    const updated = await prisma.system_settings.update({
      where: { id: 1 },
      data,
    });

    res.json(updated);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
