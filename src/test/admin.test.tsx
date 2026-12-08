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
      if (name === "deleteUser") backend.deleteUser(JSON.parse(String(options?.body))[0]);
      if (name === "setPermissions") {
        const [changes, version] = JSON.parse(String(options?.body));
        backend.setPermissions(changes, version);
      }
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
  ["admin@parktalk.co", "เริ่มต้นด้วยโครงการแรก", true],
  ["dev1@parktalk.co", "คุณยังไม่ได้เข้าร่วมโครงการ", false],
] as const)("shows the empty projects page for %s", async (email, heading, canCreate) => {
  backend.getDb().projects.length = 0;
  await login(email, DEMO_PASSWORD);
  window.history.replaceState(null, "", "/projects");
  render(<App />);

  expect(await screen.findByRole("heading", { name: heading })).toBeInTheDocument();
  if (canCreate) {
    fireEvent.click(screen.getByRole("button", { name: "สร้างโครงการ" }));
    expect(await screen.findByRole("dialog", { name: "สร้างโครงการใหม่" })).toBeInTheDocument();
  } else {
    expect(screen.queryByRole("button", { name: "สร้างโครงการ" })).not.toBeInTheDocument();
    expect(screen.getByText(/ติดต่อผู้จัดการโครงการ/)).toBeInTheDocument();
  }
});

it.each([
  ["/dashboard", /^สวัสดี /],
  ["/my-tasks", "งานของฉัน"],
  ["/projects", "โครงการทั้งหมด"],
  ["/projects/P1/board", "Open"],
  ["/tasks/PT-1", /^PT-1 · /],
  ["/team/workload", "ภาระงานทีม"],
  ["/calendar", "ปฏิทินรวม"],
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

it("applies the saved board theme across pages and persists a change in the navbar", async () => {
  await login("admin@parktalk.co", DEMO_PASSWORD);
  localStorage.setItem("parktalk-board-theme:U1", "light");
  window.history.replaceState(null, "", "/projects/P1/board");
  const { unmount } = render(<App />);

  const theme = await screen.findByRole("button", { name: "ธีมสว่าง" });
  expect(theme).toHaveAttribute("aria-pressed", "true");
  expect(document.documentElement).toHaveAttribute("data-theme", "light");
  expect(screen.getByRole("img", { name: "WEBPARK" })).toHaveAttribute("src", "/brand/webpark-logo.png");

  fireEvent.click(screen.getByRole("link", { name: "โครงการทั้งหมด" }));
  expect(await screen.findByRole("heading", { name: "โครงการทั้งหมด" })).toBeInTheDocument();
  expect(document.documentElement).toHaveAttribute("data-theme", "light");
  fireEvent.click(screen.getByRole("button", { name: "ธีมสว่าง" }));
  expect(document.documentElement).toHaveAttribute("data-theme", "dark");
  expect(screen.getByRole("img", { name: "WEBPARK" })).toHaveAttribute("src", "/brand/webpark-logo-dark.png");

  unmount();
  window.history.replaceState(null, "", "/admin");
  render(<App />);
  expect(await screen.findByRole("heading", { name: "แดชบอร์ดผู้ดูแล" })).toBeInTheDocument();
  expect(document.documentElement).toHaveAttribute("data-theme", "dark");
});

it("previews a valid drop into an empty column and shows why a restricted column rejects it", async () => {
  backend.getDb().tasks = backend.getDb().tasks.filter((task) => task.id === "PT-1");
  backend.getDb().projects[0].listColors = { open: "#aabbcc", testing: "#112233" };
  await login("admin@parktalk.co", DEMO_PASSWORD);
  window.history.replaceState(null, "", "/projects/P1/board");
  const { container } = render(<App />);

  const open = await screen.findByRole("region", { name: "Open 0 การ์ด" });
  const testing = screen.getByRole("region", { name: "Testing 0 การ์ด" });
  const card = container.querySelector('[data-card="PT-1"]')!;
  expect(within(open).getByRole("button", { name: "เพิ่มการ์ด" })).toBeInTheDocument();
  expect(within(open).queryByText("วางการ์ดที่นี่")).not.toBeInTheDocument();

  const hit = vi.fn().mockReturnValue(open);
  const original = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: hit });
  try {
    fireEvent(card, new MouseEvent("pointerdown", { bubbles: true, clientX: 10 }));
    fireEvent(window, new MouseEvent("pointermove", { clientX: 25 }));
    expect(open).toHaveStyle("border-color: #aabbcc");
    expect(within(open).getByText("วางการ์ดที่นี่")).toHaveStyle("border-color: #aabbcc");
    expect(container.querySelector('[data-card="PT-1"][tabindex="-1"]')).toHaveStyle("--tw-ring-color: #aabbcc");

    hit.mockReturnValue(testing);
    fireEvent(window, new MouseEvent("pointermove", { clientX: 40 }));
    expect(within(open).queryByText("วางการ์ดที่นี่")).not.toBeInTheDocument();
    expect(within(testing).getByText("งานที่ต้องตรวจรับต้องผ่าน Review ก่อน")).toBeInTheDocument();
    expect(testing).toHaveClass("border-red-500/70");
    expect(testing.style.borderColor).toBe("");
    expect(within(testing).queryByText("วางการ์ดที่นี่")).not.toBeInTheDocument();

    fireEvent(window, new MouseEvent("pointercancel"));
    expect(within(testing).queryByText("งานที่ต้องตรวจรับต้องผ่าน Review ก่อน")).not.toBeInTheDocument();
  } finally {
    if (original) Object.defineProperty(document, "elementFromPoint", original);
    else Reflect.deleteProperty(document, "elementFromPoint");
  }
});

it("fills the timeline through today's marker while keeping completed and overdue styles", async () => {
  const date = (offset: number) => {
    const day = new Date();
    day.setHours(12, 0, 0, 0);
    day.setDate(day.getDate() + offset);
    return day.toISOString();
  };
  const tasks = backend.getDb().tasks;
  const base = tasks.find((task) => task.id === "PT-1")!;
  backend.getDb().tasks = [
    { ...base, title: "Active timeline", startDate: date(-2), dueDate: date(2) },
    { ...base, id: "PT-2", title: "Future timeline", startDate: date(1), dueDate: date(2) },
    { ...base, id: "PT-3", title: "Overdue timeline", startDate: date(-3), dueDate: date(-1) },
    { ...base, id: "PT-4", title: "Completed timeline", status: "done", startDate: date(-3), dueDate: date(-1) },
  ];
  await login("admin@parktalk.co", DEMO_PASSWORD);
  window.history.replaceState(null, "", "/projects/P1/board?view=timeline");
  render(<App />);

  const active = await screen.findByRole("button", { name: /Active timeline/ });
  expect(active.querySelector(".bg-secondary")).toHaveStyle({ width: "87px" });
  expect(screen.getByRole("button", { name: /Future timeline/ }).querySelector(".bg-secondary")).toBeNull();
  const overdue = screen.getByRole("button", { name: /Overdue timeline/ });
  expect(overdue.querySelector(".bg-secondary")).toHaveStyle({ width: "102px" });
  expect(overdue.querySelector(".ring-red-500")).toBeInTheDocument();
  const completed = screen.getByRole("button", { name: /Completed timeline/ });
  expect(completed.querySelector('[class*="bg-emerald-500"]')).toBeInTheDocument();
  expect(completed.querySelector(".bg-secondary")).toBeNull();
});

it("switches board views from the toolbar and returns from project calendar to the global calendar", async () => {
  await login("admin@parktalk.co", DEMO_PASSWORD);
  window.history.replaceState(null, "", "/projects/P1/board");
  render(<App />);

  const views = await screen.findByRole("navigation", { name: "มุมมองบอร์ด" });
  const table = within(views).getByRole("button", { name: "ตาราง" });
  fireEvent.click(table);
  expect(table).toHaveAttribute("aria-current", "page");
  expect(window.location.search).toBe("?view=table");
  fireEvent.click(within(views).getByRole("button", { name: "ไทม์ไลน์" }));
  expect(screen.getByRole("button", { name: "สร้างการ์ด" })).toBeInTheDocument();
  fireEvent.click(within(views).getByRole("button", { name: "ปฏิทินโครงการ" }));
  expect(await screen.findByRole("heading", { name: /^ปฏิทินโครงการ · / })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "กลับไปบอร์ดโครงการ" })).toHaveAttribute("href", "/projects/P1/board");
  expect(window.location.search).toBe("?project=P1");
  fireEvent.click(screen.getByRole("link", { name: "ปฏิทินรวม" }));
  expect(window.location.search).toBe("");
  expect(screen.getByRole("heading", { name: "ปฏิทินรวม" })).toBeInTheDocument();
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

it("lets Super Admin delete an account with no history after confirming", async () => {
  const db = backend.getDb();
  db.users.push({ id: "UQA", name: "QA ชั่วคราว", email: "qa.tmp@parktalk.co", role: "developer", department: "", password: "x", active: true, createdAt: new Date().toISOString() });
  await login("admin@parktalk.co", DEMO_PASSWORD);
  window.history.replaceState(null, "", "/admin/users");
  render(<App />);

  const remove = await screen.findByRole("button", { name: "ลบบัญชี QA ชั่วคราว" });
  const developer = db.users.find((user) => user.id === "U4")!;
  expect(screen.getByRole("button", { name: `ลบบัญชี ${developer.name}` })).toBeDisabled();
  expect(screen.getByRole("button", { name: `ลบบัญชี ${db.users[0].name}` })).toBeDisabled();

  fireEvent.click(remove);
  const dialog = await screen.findByRole("alertdialog", { name: "ลบบัญชี QA ชั่วคราว?" });
  fireEvent.click(within(dialog).getByRole("button", { name: "ยืนยันลบบัญชี" }));

  await waitFor(() => expect(screen.queryByText("QA ชั่วคราว")).not.toBeInTheDocument());
  expect(backend.getDb().users.some((user) => user.id === "UQA")).toBe(false);
  expect(backend.getDb().auditLogs[0]).toMatchObject({ action: "delete", entityId: "UQA" });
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

  expect(await screen.findByRole("heading", { name: "โครงการทั้งหมด" })).toBeInTheDocument();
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

it("saves system permissions only after a review, and refuses a stale save", async () => {
  await login("admin@parktalk.co", DEMO_PASSWORD);
  window.history.replaceState(null, "", "/admin/permissions");
  render(<App />);

  const cell = await screen.findByRole("checkbox", { name: "Team Leader · ดูทุก Project" });
  expect(screen.getByRole("checkbox", { name: "Project Manager · เป็นผู้ดูแลโครงการได้ (ล็อก)" })).toBeDisabled();
  expect(screen.getByRole("checkbox", { name: "Super Admin · สร้าง Project (ล็อก)" })).toBeDisabled();
  expect(screen.queryByRole("checkbox", { name: /สร้าง Board/ })).not.toBeInTheDocument();

  fireEvent.click(cell);
  expect(backend.getDb().settings.permissions.team_leader.viewAllProjects).toBe(false); // only in the draft
  expect(screen.getByRole("status")).toHaveTextContent("ยังไม่บันทึก 1 รายการ");

  fireEvent.click(screen.getByRole("button", { name: "บันทึก (1)" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(within(dialog).getByText(/ผู้ใช้ 1 คนจะได้สิทธิ์นี้/)).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole("button", { name: "ยืนยันบันทึก" }));
  await waitFor(() => expect(backend.getDb().settings.permissions.team_leader.viewAllProjects).toBe(true));
  expect(backend.getDb().auditLogs[0].detail).toBe("team_leader · viewAllProjects: ไม่อนุญาต → อนุญาต");
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(""));

  // Another admin saves meanwhile; this page's next save is refused and nothing is written.
  fireEvent.click(screen.getByRole("checkbox", { name: "Developer · สร้าง Project" }));
  backend.getDb().settings.permissions.project_manager.viewAllProjects = true;
  fireEvent.click(screen.getByRole("button", { name: "บันทึก (1)" }));
  fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "ยืนยันบันทึก" }));
  expect(await screen.findByText(/มีผู้อื่นแก้สิทธิ์ไปก่อนแล้ว/)).toBeInTheDocument();
  expect(backend.getDb().settings.permissions.developer.createProject).toBe(false);
});

it("opens the read-only view-as page from the admin menu", async () => {
  await login("admin@parktalk.co", DEMO_PASSWORD);
  window.history.replaceState(null, "", "/admin/view-as");
  render(<App />);
  expect(await screen.findByRole("heading", { level: 1, name: "ดูสิทธิ์ในมุมผู้ใช้" })).toBeInTheDocument();
  expect(screen.getByText("เลือกบัญชีเพื่อดูสิทธิ์ในแต่ละโครงการ")).toBeInTheDocument();
  expect(screen.getAllByRole("link", { name: /ดูสิทธิ์ในมุมผู้ใช้/ }).length).toBeGreaterThan(0);
});
