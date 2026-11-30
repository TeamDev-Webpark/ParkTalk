import { beforeEach, describe, expect, it } from "vitest";
import { can, moveDeniedReason, moveKind } from "@/lib/parktalk/permissions";
import { createSeed, DEMO_PASSWORD } from "./fixtures";
import {
  assignTask,
  changePassword,
  claimTask,
  createTask,
  deleteProject,
  getDb,
  login,
  logout,
  moveTask,
  resetDemoData,
  resetPassword,
  setBoardPermission,
  setListColor,
  updateTask,
  updateSettings,
  updateProfile,
  updateUser,
} from "./domain-fixture";
import { createActions, runDeadlineCheckOn } from "@/lib/parktalk/domain";

const H = 3600_000;

describe("permissions", () => {
  it("lets a project manager set and reset colors for system and custom lists", () => {
    getDb().projects[0].boards[0].lists = [{ id: "L1", name: "Custom" }];
    login("pm@parktalk.co", DEMO_PASSWORD);
    setListColor("P1", "review", "#AABBCC");
    setListColor("P1", "L1", "#123456");
    expect(getDb().projects[0].listColors).toEqual({ review: "#aabbcc", L1: "#123456" });
    expect(() => setListColor("P1", "other", "#123456")).toThrow();
    expect(() => setListColor("P1", "review", "red")).toThrow();
    login("dev1@parktalk.co", DEMO_PASSWORD);
    expect(() => setListColor("P1", "review", null)).toThrow();
    login("pm@parktalk.co", DEMO_PASSWORD);
    setListColor("P1", "review", null);
    expect(getDb().projects[0].listColors).toEqual({ L1: "#123456" });
  });
  const db = createSeed();
  const [admin, pm, lead, dev1] = db.users;
  const p1 = db.projects[0];
  const p2 = db.projects[1];

  it("follows the planning-doc matrix", () => {
    expect(can(db, admin, "manageUsers")).toBe(true);
    expect(can(db, pm, "createProject")).toBe(true);
    expect(can(db, lead, "createProject")).toBe(false);
    expect(can(db, lead, "assignTask", p1)).toBe(true);
    expect(can(db, dev1, "assignTask", p1)).toBe(false);
    expect(can(db, dev1, "selfAssign", p1)).toBe(true);
  });

  it("scopes non-admin roles to their projects", () => {
    expect(can(db, lead, "assignTask", p2)).toBe(false); // lead is not in P2
    expect(can(db, admin, "assignTask", p2)).toBe(true);
  });

  it("reserves Super Admin permissions at both scopes, including with saved overrides", () => {
    const state = createSeed();
    const [admin] = state.users;
    const [project] = state.projects;
    const [board] = project.boards;
    state.settings.permissions.super_admin.createProject = false;
    board.permissions = { ...state.settings.permissions, super_admin: { createTask: false } };
    const actions = createActions(state, admin.id, { hash: String, verify: (value, hash) => value === hash });

    expect(can(state, admin, "createProject")).toBe(true);
    expect(can(state, admin, "createTask", project, board.id)).toBe(true);
    expect(() => actions.setPermission("super_admin", "createProject", false)).toThrow();
    expect(() => actions.setBoardPermission(project.id, board.id, "super_admin", "createTask", false)).toThrow();
    actions.setBoardPermission(project.id, board.id, "developer", "createTask", false);
    expect(board.permissions.developer.createTask).toBe(false);
  });

  it("requires Review before Testing/Deploy/Done when a reviewer is set", () => {
    const t = db.tasks.find((x) => x.id === "PT-4")!; // in_progress, reviewer = lead
    expect(moveDeniedReason(db, lead, t, "testing")).toMatch(/Review/);
    expect(moveDeniedReason(db, lead, t, "done")).toMatch(/Review/);
    const review = db.tasks.find((x) => x.id === "PT-7")!; // review, assignee dev1
    expect(moveDeniedReason(db, lead, review, "testing")).toBeNull();
    expect(moveDeniedReason(db, dev1, review, "testing")).not.toBeNull();
    expect(moveKind(review, "in_progress")).toBe("revision");
    expect(moveKind(review, "testing")).toBe("approve");
    const testing = db.tasks.find((x) => x.id === "PT-10")!; // approved, assignee dev1
    expect(moveDeniedReason(db, dev1, testing, "deploy")).toBeNull();
    expect(moveDeniedReason(db, dev1, testing, "done")).toMatch(/ผู้ตรวจรับ/);
  });
});

describe("store actions", () => {
  beforeEach(() => {
    localStorage.clear();
    resetDemoData();
    logout();
  });

  it("lets a project manager delete their project and cleans up pending notices without affecting other projects", () => {
    login("lead@parktalk.co", DEMO_PASSWORD);
    expect(() => deleteProject("P1")).toThrow();

    login("admin@parktalk.co", DEMO_PASSWORD);
    updateSettings({ emailEnabled: true, workingHoursOnly: true, workStart: "00:00", workEnd: "00:00" });
    login("pm@parktalk.co", DEMO_PASSWORD);
    const input = { title: "ทดสอบลบโครงการ", description: "", priority: "low" as const, assigneeId: "U4", dueDate: new Date(Date.now() + H).toISOString() };
    const deletedTask = createTask({ ...input, projectId: "P1", boardId: "B1" });
    const otherTask = createTask({ ...input, projectId: "P2", boardId: "B4" });
    const queued = getDb().emails.find((email) => email.status === "queued" && email.body.includes(`/tasks/${deletedTask.id}\n`));
    expect(queued).toBeDefined();

    deleteProject("P1");

    const db = getDb();
    expect(db.projects.map((project) => project.id)).toEqual(["P2"]);
    expect(db.tasks.some((task) => task.projectId === "P1")).toBe(false);
    expect(db.tasks.some((task) => task.id === otherTask.id)).toBe(true);
    expect(db.notifications.some((notice) => notice.taskId === deletedTask.id)).toBe(false);
    expect(db.notifications.some((notice) => notice.taskId === otherTask.id)).toBe(true);
    expect(db.emails.some((email) => email.id === queued?.id)).toBe(false);
    expect(db.emails.some((email) => email.body.includes(`/tasks/${otherTask.id}\n`))).toBe(true);
    expect(db.auditLogs[0]).toMatchObject({ action: "delete", entity: "project", entityId: "P1" });
  });

  it("enforces permissions independently on each board and checks the destination of a transfer", () => {
    const input = {
      projectId: "P1", boardId: "B2", title: "Board permission check", description: "",
      priority: "low" as const, dueDate: new Date(Date.now() + H).toISOString(),
    };
    login("pm@parktalk.co", DEMO_PASSWORD);
    setBoardPermission("P1", "B1", "developer", "createTask", false);
    setBoardPermission("P1", "B2", "developer", "assignTask", true);
    login("dev1@parktalk.co", DEMO_PASSWORD);
    expect(() => setBoardPermission("P1", "B1", "developer", "createTask", true)).toThrow();
    expect(() => createTask({ ...input, boardId: "B1" })).toThrow();
    const task = createTask(input);
    expect(() => updateTask(task.id, { boardId: "B1" })).toThrow();
    assignTask(task.id, "U5", "");
    expect(getDb().tasks.find((entry) => entry.id === task.id)).toMatchObject({ boardId: "B2", assigneeId: "U5" });
    expect(() => assignTask("PT-4", "U5", "x")).toThrow();
    expect(getDb().auditLogs.some((log) => log.action === "permission")).toBe(true);
  });

  it("applies explicit board settings with default permissions on other boards", () => {
    login("pm@parktalk.co", DEMO_PASSWORD);
    setBoardPermission("P1", "B1", "developer", "createTask", false);
    const developer = login("dev1@parktalk.co", DEMO_PASSWORD);
    const db = getDb();
    expect(can(db, developer, "createTask", db.projects[0], "B1")).toBe(false);
    expect(can(db, developer, "createTask", db.projects[0], "B2")).toBe(true);
  });

  it("notifies old and new assignee on reassignment with reason", () => {
    login("lead@parktalk.co", DEMO_PASSWORD);
    expect(() => assignTask("PT-2", "U4", "")).toThrow(/เหตุผล/);
    assignTask("PT-2", "U4", "ย้ายภาระงาน");
    const db = getDb();
    expect(db.tasks.find((t) => t.id === "PT-2")!.assigneeId).toBe("U4");
    expect(db.notifications.some((n) => n.userId === "U4" && n.type === "reassigned")).toBe(true);
    expect(db.notifications.some((n) => n.userId === "U5" && n.type === "reassigned")).toBe(true);
    expect(db.emails.some((e) => e.to === "dev1@parktalk.co")).toBe(true);
    expect(db.auditLogs[0].action).toBe("reassign");
  });

  it("lets a developer claim an open task but not assign", () => {
    login("dev2@parktalk.co", DEMO_PASSWORD);
    expect(() => assignTask("PT-2", "U4", "x")).toThrow();
    claimTask("PT-3");
    expect(getDb().tasks.find((t) => t.id === "PT-3")!.assigneeId).toBe("U5");
  });

  it("does not let users change their own role", () => {
    login("admin@parktalk.co", DEMO_PASSWORD);
    expect(() => updateUser("U1", { role: "developer" })).toThrow();
  });

  it("updates only the signed-in user's profile and requires their current password", () => {
    expect(() => updateProfile("New name", "Design")).toThrow();
    const user = login("dev1@parktalk.co", DEMO_PASSWORD);
    expect(() => updateProfile("  ", "Design")).toThrow();
    updateProfile(" New name ", " Design ");
    expect(getDb().users.find((entry) => entry.id === user.id)).toMatchObject({
      name: "New name", department: "Design", email: user.email, role: user.role,
    });
    expect(() => resetPassword(user.id, "new-password")).toThrow();
    expect(() => changePassword("wrong-password", "new-password")).toThrow();
    expect(() => changePassword(DEMO_PASSWORD, "short")).toThrow();
    changePassword(DEMO_PASSWORD, "new-password");
    logout();
    expect(() => login(user.email, DEMO_PASSWORD)).toThrow();
    expect(login(user.email, "new-password").name).toBe("New name");
  });

  it("review flow: submit, revision with reason, approve, close", () => {
    login("dev1@parktalk.co", DEMO_PASSWORD);
    const t = createTask({ projectId: "P1", boardId: "B1", title: "x", description: "", priority: "low", dueDate: new Date(Date.now() + 99 * H).toISOString(), assigneeId: "U4", reviewerId: "U3" });
    expect(t.status).toBe("todo");
    moveTask(t.id, "in_progress");
    expect(() => moveTask(t.id, "testing")).toThrow(/Review/);
    moveTask(t.id, "review");
    expect(() => moveTask(t.id, "testing")).toThrow();
    logout();
    login("lead@parktalk.co", DEMO_PASSWORD);
    expect(() => moveTask(t.id, "in_progress")).toThrow(/เหตุผล/);
    moveTask(t.id, "in_progress", "แก้ test");
    let cur = getDb().tasks.find((x) => x.id === t.id)!;
    expect(cur.inRevision).toBe(true);
    expect(getDb().notifications.some((n) => n.userId === "U4" && n.type === "revision")).toBe(true);
    logout();
    login("dev1@parktalk.co", DEMO_PASSWORD);
    moveTask(t.id, "review");
    logout();
    login("lead@parktalk.co", DEMO_PASSWORD);
    moveTask(t.id, "testing");
    cur = getDb().tasks.find((x) => x.id === t.id)!;
    expect(cur.approvedAt).not.toBeNull();
    expect(cur.inRevision).toBe(false);
    moveTask(t.id, "done");
    cur = getDb().tasks.find((x) => x.id === t.id)!;
    expect(cur.status).toBe("done");
    expect(cur.completedAt).not.toBeNull();
    expect(cur.revisionCount).toBe(1);
  });

  it("orders cards within a list and blocks creating straight into Done", () => {
    login("lead@parktalk.co", DEMO_PASSWORD);
    const order = () => getDb().tasks.filter((t) => t.projectId === "P1" && t.status === "todo").sort((a, b) => a.order - b.order).map((t) => t.id);
    const first = order()[0];
    moveTask("PT-20", "todo", "", first);
    expect(order()[0]).toBe("PT-20");
    moveTask("PT-20", "todo", "", null);
    expect(order().at(-1)).toBe("PT-20");
    expect(() => createTask({ projectId: "P1", boardId: "B1", title: "x", description: "", priority: "low", dueDate: new Date().toISOString(), status: "done" })).toThrow();
  });
});

describe("deadline monitor", () => {
  it("sends due-soon and overdue once, escalates, and repeats per window", () => {
    const now = Date.now();
    const db = createSeed(now);
    runDeadlineCheckOn(db, now);
    const first = db.notifications.length;
    // PT-5 overdue 6h → assignee; PT-6 due in 10h → due soon; documents ignored
    expect(db.notifications.some((n) => n.type === "overdue" && n.taskId === "PT-5" && n.userId === "U5")).toBe(true);
    expect(db.notifications.some((n) => n.type === "due_soon" && n.taskId === "PT-6")).toBe(true);
    expect(db.notifications.some((n) => n.taskId === "PT-18")).toBe(false);
    expect(db.notifications.some((n) => n.type === "overdue_escalation")).toBe(false);

    runDeadlineCheckOn(db, now + 60_000);
    expect(db.notifications.length).toBe(first); // dedup

    runDeadlineCheckOn(db, now + 25 * H);
    expect(db.notifications.some((n) => n.type === "overdue_escalation" && n.taskId === "PT-5" && n.userId === "U3")).toBe(true);
    expect(db.notifications.filter((n) => n.type === "overdue" && n.taskId === "PT-5").length).toBe(2); // daily repeat
  });

  it("keeps deadline email queued until delivery", () => {
    const db = createSeed();
    runDeadlineCheckOn(db);
    expect(db.emails.length).toBeGreaterThan(0);
    expect(db.emails.every((email) => email.status === "queued" && email.sentAt === null)).toBe(true);
  });
});
