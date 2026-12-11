import "dotenv/config";
import bcrypt from "bcryptjs";
import { prisma } from "./lib/prisma.js";

async function main() {
  const email = (process.env.DEVHUB_ADMIN_EMAIL ?? process.env.PARKTALK_ADMIN_EMAIL)?.trim().toLowerCase();
  const name = (process.env.DEVHUB_ADMIN_NAME ?? process.env.PARKTALK_ADMIN_NAME)?.trim();
  const password = process.env.DEVHUB_ADMIN_PASSWORD ?? process.env.PARKTALK_ADMIN_PASSWORD;
  if (!email || !name || name.length > 150 || !password || password.length < 12 || Buffer.byteLength(password) > 72) {
    throw new Error("Set DEVHUB_ADMIN_EMAIL, DEVHUB_ADMIN_NAME and DEVHUB_ADMIN_PASSWORD (at least 12 characters and at most 72 bytes).");
  }
  const settings = await prisma.system_settings.findUniqueOrThrow({ where: { id: 1 } });
  if (!email.endsWith(`@${settings.email_domain}`) || !/^[^@\s]+@[^@\s]+$/.test(email) || email.length > 255) {
    throw new Error("Administrator email must use the company domain in system_settings.");
  }
  await prisma.users.create({
    data: { name, email, password_hash: await bcrypt.hash(password, 12), role: "super_admin" },
  });
  console.log("Super Admin created.");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error && error.name === "Error" ? error.message : "Could not create Super Admin. Verify the database and that the email is unused.");
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
