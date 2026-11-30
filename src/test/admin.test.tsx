import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "@/App";
import { DEMO_PASSWORD } from "./fixtures";
import { login, logout, updateSettings, updateUser } from "@/lib/parktalk/store";
import * as backend from "./domain-fixture";

beforeEach(() => {
  vi.stubGlobal("fetch", async (input: string, options?: RequestInit) => {
    try {
      if (input.endsWith("/health")) return Response.json({ status: "ok" });
      if (input.endsWith("/auth/login")) {
        const { email, password } = JSON.parse(String(options?.body));
        const user = backend.login(email, password);
        return Response.json({ token: user.id });
      }
      const userId = new Headers(options?.headers).get("Authorization")?.slice(7);
      if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });
      const name = input.split("/").pop();
      if (name === "updateUser") {
        const [id, patch] = JSON.parse(String(options?.body));
        backend.updateUser(id, patch);
      }
      if (name === "updateSettings") backend.updateSettings(JSON.parse(String(options?.body))[0]);
      return Response.json({ userId, db: backend.getDb() });
    } catch (error) {
      return Response.json({ error: (error as Error).message }, { status: 403 });
    }
  });
  localStorage.clear();
  backend.resetDemoData();
  logout();
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it.each([
  ["/dashboard", /^สวัสดี /],
  ["/my-tasks", "งานของฉัน"],
  ["/projects", "บอร์ดทั้งหมด"],
  ["/projects/P1/board", "Open"],
  ["/tasks/PT-1", /^PT-1 · /],
  ["/team/workload", "ภาระงานทีม"],
  ["/calendar", "ปฏิทินงาน"],
  ["/notifications", "การแจ้งเตือน"],
  ["/profile", "ตั้งค่าโปรไฟล์"],
  ["/admin/permissions", "สิทธิ์ระดับระบบ"],
  ["/admin/settings", "ตั้งค่าระบบ"],
  ["/admin/audit-logs", "ประวัติระบบ (Audit Log)"],
] as const)("renders %s with workspace data", async (path, heading) => {
  await login("admin@parktalk.co", DEMO_PASSWORD);
  window.history.replaceState(null, "", path);
  render(<App />);
  expect((await screen.findAllByRole("heading", { name: heading })).length).toBeGreaterThan(0);
  expect(screen.queryByText("เกิดข้อผิดพลาดในการแสดงผล")).not.toBeInTheDocument();
});

it("shows the admin overview and lets Super Admin edit a user's details", async () => {
  await login("admin@parktalk.co", DEMO_PASSWORD);
  window.history.replaceState(null, "", "/admin");
  render(<App />);

  expect(await screen.findByRole("heading", { name: "แดชบอร์ดผู้ดูแล" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "ผู้ใช้แยกตามบทบาท" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "กิจกรรมระบบล่าสุด" })).toBeInTheDocument();
  const sidebar = screen.getByRole("navigation", { name: "เมนูผู้ดูแลระบบ" });
  expect(screen.queryByRole("navigation", { name: "เมนูหลัก" })).not.toBeInTheDocument();
  const accountsLink = within(sidebar).getByRole("link", { name: "บัญชีผู้ใช้" });
  fireEvent.click(accountsLink);
  expect(screen.getByRole("navigation", { name: "เมนูผู้ดูแลระบบ" })).toBe(sidebar);
  expect(accountsLink).toHaveAttribute("aria-current", "page");
  expect(screen.queryByRole("heading", { name: "แดชบอร์ดผู้ดูแล" })).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "บัญชีผู้ใช้" })).toBeInTheDocument();

  const developer = backend.getDb().users.find((user) => user.id === "U4")!;
  fireEvent.click(screen.getByRole("button", { name: `แก้ไขข้อมูล ${developer.name}` }));
  const dialog = screen.getByRole("dialog", { name: "แก้ไขข้อมูลผู้ใช้" });
  fireEvent.change(within(dialog).getByLabelText("ชื่อ-นามสกุล"), { target: { value: "ชื่อที่แก้ไข" } });
  fireEvent.change(within(dialog).getByLabelText("แผนก"), { target: { value: " QA " } });
  fireEvent.click(within(dialog).getByRole("button", { name: "บันทึก" }));

  expect(await screen.findByText("ชื่อที่แก้ไข")).toBeInTheDocument();
  expect(backend.getDb().users.find((user) => user.id === developer.id)).toMatchObject({ name: "ชื่อที่แก้ไข", department: "QA" });
  expect(backend.getDb().auditLogs.some((log) => log.action === "update" && log.entityId === developer.id)).toBe(true);
});

it.each(["sidebar", "mobile menu"])("goes from the admin area to the boards page from the %s", async (place) => {
  await login("admin@parktalk.co", DEMO_PASSWORD);
  window.history.replaceState(null, "", "/admin");
  render(<App />);
  await screen.findByRole("heading", { name: "แดชบอร์ดผู้ดูแล" });

  let menu = screen.getByRole("complementary");
  if (place === "mobile menu") {
    fireEvent.click(screen.getByRole("button", { name: "เปิดเมนูผู้ดูแลระบบ" }));
    menu = await screen.findByRole("dialog");
  }
  fireEvent.click(within(menu).getByRole("link", { name: "ไปหน้าบอร์ด" }));

  expect(await screen.findByRole("heading", { name: "บอร์ดทั้งหมด" })).toBeInTheDocument();
  expect(window.location.pathname).toBe("/projects");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it.each([false, true])("opens the admin dashboard and stores the session according to remember=%s", async (remember) => {
  window.history.replaceState(null, "", "/login");
  render(<App />);

  fireEvent.change(screen.getByLabelText("อีเมล"), { target: { value: "admin@parktalk.co" } });
  fireEvent.change(screen.getByLabelText("รหัสผ่าน"), { target: { value: DEMO_PASSWORD } });
  if (remember) fireEvent.click(screen.getByRole("checkbox", { name: "จดจำการเข้าสู่ระบบ" }));
  fireEvent.click(screen.getByRole("button", { name: "เข้าสู่ระบบ" }));

  await waitFor(() => expect(window.location.pathname).toBe("/admin"));
  expect(screen.getByRole("heading", { name: "แดชบอร์ดผู้ดูแล" })).toBeInTheDocument();
  expect(localStorage.getItem("parktalk_jwt_token")).toBe(remember ? "U1" : null);
  expect(sessionStorage.getItem("parktalk_jwt_token")).toBe(remember ? null : "U1");
  cleanup();
  logout();
  expect(localStorage.getItem("parktalk_jwt_token")).toBeNull();
  expect(sessionStorage.getItem("parktalk_jwt_token")).toBeNull();
});

it("blocks admin routes and changes for a non-admin even with a legacy manageUsers grant", async () => {
  backend.getDb().settings.permissions.project_manager.manageUsers = true;
  await login("pm@parktalk.co", DEMO_PASSWORD);
  window.history.replaceState(null, "", "/admin/audit-logs");
  render(<App />);

  expect(window.location.pathname).toBe("/dashboard");
  expect(screen.queryByRole("heading", { name: "ประวัติระบบ (Audit Log)" })).not.toBeInTheDocument();
  await act(async () => {
    await expect(updateUser("U4", { name: "ชื่อที่แก้ไข" })).rejects.toThrow();
    await expect(updateSettings({ companyName: "New company" })).rejects.toThrow();
  });
});
