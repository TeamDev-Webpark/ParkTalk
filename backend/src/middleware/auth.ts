import { Request, Response, NextFunction } from "express";
import "dotenv/config";
import { createHash } from "node:crypto";
import jwt from "jsonwebtoken";
import { prisma } from "../lib/prisma.js";

export interface AuthUser {
  id: string;
  email: string;
  role: string;
  name: string;
  /** Fingerprint of the password hash the token was issued for; a password change revokes the token. */
  pv?: string;
}

export interface AuthRequest extends Request {
  user?: AuthUser;
}

export function jwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) throw new Error("JWT_SECRET must be at least 32 bytes");
  return secret;
}

export function passwordVersion(passwordHash: string) {
  return createHash("sha256").update(passwordHash).digest("base64url").slice(0, 16);
}

export function issueToken(user: { id: string; email: string; role: string; name: string; password_hash: string }) {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role, name: user.name, pv: passwordVersion(user.password_hash) },
    jwtSecret(),
    { expiresIn: "7d", algorithm: "HS256" },
  );
}

const unauthorized = (res: Response) => res.status(401).json({ error: "Unauthorized: Token expired or invalid" });

export async function authenticate(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Unauthorized: Missing or invalid token" });
  }

  let decoded: AuthUser;
  try {
    decoded = jwt.verify(authHeader.split(" ")[1], jwtSecret(), { algorithms: ["HS256"] }) as AuthUser;
  } catch {
    return unauthorized(res);
  }
  try {
    const user = await prisma.users.findUnique({ where: { id: decoded.id }, select: { password_hash: true, active: true } });
    if (!user?.active || !decoded.pv || decoded.pv !== passwordVersion(user.password_hash)) return unauthorized(res);
  } catch {
    return res.status(503).json({ error: "เชื่อมต่อฐานข้อมูลไม่ได้ กรุณาลองอีกครั้ง" });
  }
  req.user = decoded;
  next();
}
