import { Router } from "express";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { createLimiter } from "../lib/rate-limit.js";
import { authenticate, AuthRequest, issueToken } from "../middleware/auth.js";

const router = Router();
const FIFTEEN_MINUTES = 15 * 60_000;
// Failed logins: 5 per account and 50 per client address in 15 minutes. Registrations: 10 per address per hour.
const accountFailures = createLimiter(5, FIFTEEN_MINUTES);
const addressFailures = createLimiter(50, FIFTEEN_MINUTES);
const registrations = createLimiter(10, 60 * 60_000);
const tooMany = (seconds: number) => ({ error: `ลองหลายครั้งเกินไป กรุณารอ ${Math.ceil(seconds / 60)} นาทีแล้วลองใหม่` });

const registration = z.object({
  name: z.string().trim().min(1).max(150),
  email: z.string().trim().toLowerCase().email().max(255),
  department: z.string().trim().max(100).optional().default(""),
  password: z.string().min(8).refine((value) => Buffer.byteLength(value) <= 72),
});

router.post("/register", async (req, res) => {
  const input = registration.safeParse(req.body);
  if (!input.success) {
    return res.status(400).json({ error: "ตรวจสอบชื่อ อีเมล แผนก และรหัสผ่าน (อย่างน้อย 8 ตัวอักษร สูงสุด 72 ไบต์)" });
  }
  const { name, email, department, password } = input.data;
  const duplicate = { error: "อีเมลนี้มีบัญชีอยู่แล้ว" };
  const address = req.ip ?? "unknown";
  const wait = registrations.blockedFor(address);
  if (wait) return res.status(429).set("Retry-After", String(wait)).json(tooMany(wait));
  try {
    const settings = await prisma.system_settings.findUnique({ where: { id: 1 }, select: { email_domain: true } });
    const domain = settings?.email_domain?.trim().toLowerCase();
    if (!domain) return res.status(503).json({ error: "ยังไม่ได้ตั้งค่าโดเมนอีเมลบริษัท กรุณาติดต่อผู้ดูแลระบบ" });
    if (!email.endsWith(`@${domain}`)) return res.status(400).json({ error: `ต้องใช้อีเมลบริษัท (@${domain})` });
    registrations.hit(address);
    const existing = await prisma.users.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true } });
    if (existing) return res.status(409).json(duplicate);

    const password_hash = await bcrypt.hash(password, 12);
    await prisma.$transaction(async (tx) => {
      const user = await tx.users.create({
        data: { name, email, department, password_hash, role: "developer", active: true },
        select: { id: true },
      });
      await tx.audit_logs.create({
        data: { user_id: user.id, entity: "user", entity_id: user.id, action: "self_register", detail: "สมัครและเปิดใช้งานบัญชีด้วยตนเอง" },
      });
    });
    return res.status(201).json({ status: "active" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return res.status(409).json(duplicate);
    }
    console.error("Registration failed", error instanceof Error ? error.name : "Unknown error");
    return res.status(503).json({ error: "สมัครใช้งานไม่ได้ กรุณาลองอีกครั้ง" });
  }
});

// POST /api/auth/login
router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body ?? {};
    if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password || email.length > 255 || Buffer.byteLength(password) > 72) {
      return res.status(400).json({ error: "Email and password are required" });
    }

    const normalized = email.trim().toLowerCase();
    const address = req.ip ?? "unknown";
    const wait = Math.max(accountFailures.blockedFor(normalized), addressFailures.blockedFor(address));
    if (wait) return res.status(429).set("Retry-After", String(wait)).json(tooMany(wait));
    const fail = () => {
      accountFailures.hit(normalized);
      addressFailures.hit(address);
      return res.status(401).json({ error: "อีเมลหรือรหัสผ่านไม่ถูกต้อง" });
    };

    const user = await prisma.users.findUnique({ where: { email: normalized } });
    if (!user || user.password_hash === "$2b$10$EpRnTzVlqHNP0.fUbXUwSOyuiXe/QLSUG6x8ecgy5pLBIgkNyfvqC") return fail();
    if (!(await bcrypt.compare(password, user.password_hash))) return fail();
    accountFailures.reset(normalized);
    if (!user.active) return res.status(403).json({ error: "บัญชียังไม่เปิดใช้งาน กรุณาติดต่อผู้ดูแลระบบ" });

    const token = issueToken(user);

    const { password_hash, ...safeUser } = user;
    return res.json({ token, user: safeUser });
  } catch (error: unknown) {
    console.error("Login failed", error instanceof Error ? error.name : "Unknown error");
    return res.status(500).json({ error: "เชื่อมต่อระบบเข้าสู่ระบบไม่ได้ กรุณาลองอีกครั้ง" });
  }
});

// GET /api/auth/me
router.get("/me", authenticate, async (req: AuthRequest, res) => {
  try {
    const user = await prisma.users.findUnique({
      where: { id: req.user!.id },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        department: true,
        avatar_url: true,
        active: true,
        created_at: true,
        updated_at: true,
      },
    });

    if (!user?.active) {
      return res.status(401).json({ error: "User not found" });
    }

    return res.json(user);
  } catch (error: unknown) {
    return res.status(500).json({ error: "เชื่อมต่อระบบเข้าสู่ระบบไม่ได้ กรุณาลองอีกครั้ง" });
  }
});

export default router;
