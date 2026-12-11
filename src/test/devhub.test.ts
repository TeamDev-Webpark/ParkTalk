import { beforeEach, describe, expect, it } from "vitest";
import { can, canViewProject, deletedUserName, projectAccess, moveDeniedReason, moveKind, permissionsVersion, userDeleteBlocker } from "@/lib/devhub/permissions";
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
import { createActions, runDeadlineCheckOn } from "@/lib/devhub/domain";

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
    updateSettings({ emailEnabled: true, workingHoursOnly: true, workStart: "00:00", workEnd: "00:01" });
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

describe("audit regressions", () => {
  const creds = { hash: String, verify: (value: string, hash: string) => value === hash };
  const as = (state: ReturnType<typeof createSeed>, userId: string) => createActions(state, userId, creds);
  const task = (state: ReturnType<typeof createSeed>, id: string) => state.tasks.find((entry) => entry.id === id)!;

  it("spawns one recurrence per round even when a closed task is reopened and closed again", () => {
    const state = createSeed();
    const lead = as(state, "U3");
    lead.updateTask("PT-20", { reviewerId: null });
    const before = state.tasks.length;
    lead.moveTask("PT-20", "in_progress");
    lead.moveTask("PT-20", "done");
    lead.moveTask("PT-20", "todo");
    lead.moveTask("PT-20", "in_progress");
    lead.moveTask("PT-20", "done");
    expect(state.tasks.length - before).toBe(1);
  });

  it("never lets the assignee review their own work", () => {
    const state = createSeed();
    const lead = as(state, "U3");
    expect(() => lead.updateTask("PT-4", { reviewerId: "U4" })).toThrow("ผู้ตรวจรับ");
    expect(() => lead.assignTask("PT-1", "U3", "ย้ายงาน")).toThrow("ผู้ตรวจรับ"); // U3 reviews PT-1
    expect(() => lead.createTask({ projectId: "P1", boardId: "B1", title: "x", description: "", priority: "low",
      dueDate: new Date(Date.now() + 9 * H).toISOString(), assigneeId: "U4", reviewerId: "U4" })).toThrow("ผู้ตรวจรับ");

    // a leader who is the assignee cannot approve their own card through the reviewClose permission
    const own = task(state, "PT-6");
    own.assigneeId = "U3";
    own.reviewerId = "U2";
    expect(moveDeniedReason(state, state.users[2], own, "testing")).toMatch("ตรวจรับงานของตนเอง");
    expect(moveDeniedReason(state, state.users[0], own, "testing")).toBeNull(); // Super Admin may
  });

  it("clears the reviewer and reopens unstarted work when a member is removed", () => {
    const state = createSeed();
    as(state, "U3").updateTask("PT-1", { reviewerId: "U6" });
    as(state, "U2").removeMember("P1", "U6");
    expect(task(state, "PT-1").reviewerId).toBeNull();

    as(state, "U2").removeMember("P1", "U4");
    expect(task(state, "PT-4")).toMatchObject({ assigneeId: null, status: "open" }); // was in_progress
    expect(task(state, "PT-7")).toMatchObject({ assigneeId: null, status: "review" }); // handed in work keeps its stage
  });

  it.each(["Devhub", "ParkTalk"])("drops the favourite and pending %s mail about a project the removed member can no longer see", (brand) => {
    const state = createSeed();
    const u6 = state.users.find((user) => user.id === "U6")!;
    u6.favoriteProjectIds = ["P1"];
    const mail = (id: string, taskId: string, status: "sent" | "queued") => ({ id, to: u6.email, toUserId: "U6", subject: "s",
      body: `x\n\nเปิดงาน: /tasks/${taskId}\n\n— ${brand}`, createdAt: "", status, sentAt: null });
    state.emails.push(mail("E-q", "PT-8", "queued"), mail("E-s", "PT-9", "sent"));
    state.notifications.push({ id: "N-x", userId: "U6", type: "assigned", title: "t", body: "b", taskId: "PT-8", createdAt: "", read: false } as never);
    as(state, "U2").removeMember("P1", "U6");
    expect(u6.favoriteProjectIds).toEqual([]);
    expect(state.notifications.some((n) => n.id === "N-x")).toBe(false);
    expect(state.emails.map((e) => e.id)).not.toContain("E-q");
    expect(state.emails.map((e) => e.id)).toContain("E-s"); // sent mail stays as a record
  });

  it("keeps what a removed member can still see through viewAllProjects", () => {
    const state = createSeed();
    state.settings.permissions.developer.viewAllProjects = true;
    const u6 = state.users.find((user) => user.id === "U6")!;
    u6.favoriteProjectIds = ["P1"];
    as(state, "U2").removeMember("P1", "U6");
    expect(u6.favoriteProjectIds).toEqual(["P1"]);
  });

  it("refuses to assign work to a deactivated member", () => {
    const state = createSeed();
    state.users.find((user) => user.id === "U5")!.active = false;
    expect(() => as(state, "U3").assignTask("PT-3", "U5", "")).toThrow("ใช้งานอยู่");
  });

  it("mentions only the exact member named after @", () => {
    const state = createSeed();
    state.users.find((user) => user.id === "U5")!.name = "Ann";
    state.users.find((user) => user.id === "U6")!.name = "Anna";
    as(state, "U4").addComment("PT-1", "hi @Anna please check, mail x@Ann");
    expect(state.notifications.filter((n) => n.type === "mention").map((n) => n.userId)).toEqual(["U6"]);

    as(state, "U4").addComment("PT-1", "@Ann ok");
    expect(state.notifications.filter((n) => n.type === "mention").map((n) => n.userId)).toEqual(["U5", "U6"]);
  });

  it("rejects settings that would break working hours or reminders", () => {
    const state = createSeed();
    const admin = as(state, "U1");
    expect(() => admin.updateSettings({ workStart: "18:00", workEnd: "09:00" })).toThrow("เวลาเริ่มงาน");
    expect(() => admin.updateSettings({ reminderHours: [] })).toThrow("แจ้งเตือน");
    expect(() => admin.updateSettings({ emailDomain: " " })).toThrow("โดเมน");
  });

  it("releases a deactivated user's unfinished work in every project", () => {
    const state = createSeed();
    const open = state.tasks.filter((t) => t.assigneeId === "U4" && t.status !== "done");
    expect(open.length).toBeGreaterThan(0);
    state.tasks.find((t) => t.id === "PT-2")!.reviewerId = "U4";
    as(state, "U1").setUserActive("U4", false);
    for (const t of open) {
      expect(t.assigneeId).toBeNull();
      expect(["todo", "in_progress"]).not.toContain(t.status);
    }
    expect(state.tasks.some((t) => t.reviewerId === "U4" || t.collaboratorIds.includes("U4"))).toBe(false);
  });

  it("deletes only accounts with no history and records who was deleted", () => {
    const state = createSeed();
    const admin = as(state, "U1");
    admin.createUser({ name: "QA Temp", email: "qa.temp@parktalk.co", role: "developer", department: "", password: "password1" });
    const temp = state.users.find((u) => u.email === "qa.temp@parktalk.co")!;
    expect(state.notifications.some((n) => n.userId === temp.id)).toBe(true);

    expect(() => admin.deleteUser("U1")).toThrow("ตนเอง");
    expect(() => admin.deleteUser("U4")).toThrow("ปิดบัญชีแทน");
    expect(() => as(state, "U2").deleteUser(temp.id)).toThrow();

    admin.deleteUser(temp.id);
    expect(state.users.some((u) => u.id === temp.id)).toBe(false);
    expect(state.notifications.some((n) => n.userId === temp.id)).toBe(false);
    expect(state.emails.some((e) => e.toUserId === temp.id)).toBe(false);
    expect(state.auditLogs[0]).toMatchObject({ userId: "U1", action: "delete", entity: "user", entityId: temp.id });
    expect(state.auditLogs[0].detail).toContain("qa.temp@parktalk.co");
    expect(state.auditLogs.some((l) => l.action === "create" && l.entityId === temp.id)).toBe(true);
  });

  it("deletes a self-registered account whose only log entries are about itself", () => {
    const state = createSeed();
    state.users.push({ id: "USR", name: "สมัครเอง", email: "self@parktalk.co", role: "developer", department: "", password: "x", active: true, createdAt: new Date().toISOString() });
    state.auditLogs.unshift(
      { id: "LS1", userId: "USR", action: "self_register", entity: "user", entityId: "USR", detail: "สมัครเอง", createdAt: new Date().toISOString() },
      { id: "LS2", userId: "USR", action: "change_password", entity: "user", entityId: "USR", detail: "เปลี่ยนรหัส", createdAt: new Date().toISOString() },
    );
    as(state, "U1").deleteUser("USR");
    expect(state.users.some((u) => u.id === "USR")).toBe(false);
    expect(state.auditLogs.filter((l) => l.entityId === "USR").map((l) => l.userId)).toEqual(["U1", null, null]);
    expect(deletedUserName(state.auditLogs, "USR")).toBe("สมัครเอง");

    state.auditLogs.unshift({ id: "LS3", userId: "U5", action: "update", entity: "project", entityId: "P1", detail: "", createdAt: new Date().toISOString() });
    expect(userDeleteBlocker(state, "U5")).not.toBeNull();
  });

  it("renames and deletes custom lists without losing their cards", () => {
    const state = createSeed();
    const pm = as(state, "U2");
    const list = pm.createBoardList("P1", "B1", "ด่วน");
    const other = pm.createBoardList("P1", "B1", "รอ");
    pm.moveTaskToList("PT-1", list.id, null);
    expect(() => pm.renameBoardList("P1", list.id, "รอ")).toThrow("มีอยู่แล้ว");
    expect(() => as(state, "U4").renameBoardList("P1", list.id, "x")).toThrow();
    pm.renameBoardList("P1", list.id, "ด่วนมาก");
    expect(state.projects[0].boards[0].lists!.find((l) => l.id === list.id)!.name).toBe("ด่วนมาก");
    pm.deleteBoardList("P1", list.id);
    expect(task(state, "PT-1").listId).toBeUndefined();
    expect(state.projects[0].boards[0].lists!.map((l) => l.id)).toEqual([other.id]);
  });
});

describe("permissions v2 — project roles, guards and the system matrix", () => {
  const creds = { hash: (value: string) => value, verify: (value: string, hash: string) => value === hash };
  const as = (state: ReturnType<typeof createSeed>, userId: string) => createActions(state, userId, creds);
  const roleIn = (state: ReturnType<typeof createSeed>, projectId: string, userId: string) =>
    state.projects.find((p) => p.id === projectId)!.members.find((m) => m.userId === userId)?.projectRole;

  it("does not let 'สร้าง Project' stand in for project powers", () => {
    const state = createSeed();
    state.settings.permissions.team_leader.createProject = true;
    // U3 is หัวหน้าทีม in P1: the account permission adds nothing inside the project.
    expect(() => as(state, "U3").updateProject("P1", { name: "x" })).toThrow("ไม่มีสิทธิ์แก้ไขโครงการ");
    expect(() => as(state, "U3").setMemberRole("P1", "U4", "leader")).toThrow("ผู้ดูแลโครงการ");
    // ...and a Project Manager who is a plain member cannot edit either.
    state.users.push({ id: "U7", name: "PM สอง", email: "pm2@parktalk.co", role: "project_manager", department: "", active: true, createdAt: "" });
    state.projects[0].members.push({ userId: "U7", projectRole: "member" });
    expect(() => as(state, "U7").updateProject("P1", { name: "x" })).toThrow();
    as(state, "U2").updateProject("P1", { name: "ชื่อใหม่" });
    expect(state.projects[0].name).toBe("ชื่อใหม่");
  });

  it("lets a leader invite and remove members only — never appoint or remove leaders and managers", () => {
    const state = createSeed();
    const lead = as(state, "U3");
    lead.removeMember("P1", "U6");
    lead.addMember("P1", "U6", "member");
    expect(roleIn(state, "P1", "U6")).toBe("member");
    expect(() => lead.addMember("P1", "U1", "member")).toThrow("Super Admin");
    expect(() => lead.setMemberRole("P1", "U6", "leader")).toThrow("ผู้ดูแลโครงการ");
    expect(() => lead.removeMember("P1", "U2")).toThrow(); // owner
    state.projects[0].members.push({ userId: "U7", projectRole: "leader" });
    state.users.push({ id: "U7", name: "Lead สอง", email: "lead2@parktalk.co", role: "team_leader", department: "", active: true, createdAt: "" });
    expect(() => lead.removeMember("P1", "U7")).toThrow("ผู้ดูแลโครงการ");
    expect(() => lead.setMemberRole("P1", "U3", "member")).toThrow();
  });

  it("keeps the owner a manager and every project with an active manager", () => {
    const state = createSeed();
    const admin = as(state, "U1");
    expect(() => admin.setMemberRole("P1", "U2", "member")).toThrow("เจ้าของโครงการ");
    expect(() => admin.removeMember("P1", "U2")).toThrow("เจ้าของ");
    // With the owner still a manager, a second manager may step down.
    state.users.push({ id: "U7", name: "PM สอง", email: "pm2@parktalk.co", role: "project_manager", department: "", active: true, createdAt: "" });
    admin.addMember("P1", "U7", "manager");
    admin.setMemberRole("P1", "U7", "leader");
    // A project owned by Super Admin: its only active manager cannot step down or leave.
    state.projects[1].ownerId = "U1";
    expect(() => admin.setMemberRole("P2", "U2", "member")).toThrow("อย่างน้อย 1 คน");
    expect(() => admin.removeMember("P2", "U2")).toThrow("อย่างน้อย 1 คน");
  });

  it("caps project roles by the account's 'เป็นผู้ดูแลโครงการได้'", () => {
    const state = createSeed();
    const pm = as(state, "U2");
    expect(() => pm.setMemberRole("P1", "U4", "manager")).toThrow("Developer");
    expect(() => pm.setMemberRole("P1", "U3", "manager")).toThrow("Team Leader");
    pm.setMemberRole("P1", "U4", "leader");
    as(state, "U1").setPermissions([{ role: "team_leader", action: "leadProjects", value: true }], permissionsVersion(state.settings.permissions));
    pm.setMemberRole("P1", "U3", "manager");
    expect(roleIn(state, "P1", "U3")).toBe("manager");
  });

  it("only the owner or Super Admin transfers and deletes a project", () => {
    const state = createSeed();
    state.users.push({ id: "U7", name: "PM สอง", email: "pm2@parktalk.co", role: "project_manager", department: "", active: true, createdAt: "" });
    state.projects[0].members.push({ userId: "U7", projectRole: "manager" });
    expect(() => as(state, "U7").updateProject("P1", { ownerId: "U7" })).toThrow("โอนความเป็นเจ้าของ");
    expect(() => as(state, "U7").deleteProject("P1")).toThrow();
    as(state, "U7").updateProject("P1", { description: "แก้ได้" });
    as(state, "U2").updateProject("P1", { ownerId: "U7" });
    expect(state.projects[0].ownerId).toBe("U7");
  });

  it("splits boards: leaders create, only managers delete", () => {
    const state = createSeed();
    as(state, "U3").createBoard("P1", "บอร์ดใหม่");
    const qa = state.projects[0].boards.at(-1)!;
    expect(qa.name).toBe("บอร์ดใหม่");
    expect(Object.keys(qa.permissions!.developer).sort()).toEqual(["assignTask", "changeDueDate", "createTask", "editOthersTask", "reviewClose", "selfAssign", "updateOwnTask"]);
    expect(() => as(state, "U3").deleteBoard("P1", qa.id)).toThrow("ผู้ดูแลโครงการ");
    expect(() => as(state, "U4").createBoard("P1", "x")).toThrow();
    as(state, "U2").deleteBoard("P1", qa.id);
  });

  it("denies a board action the board has never stored unless it predates explicit storage", () => {
    const state = createSeed();
    const board = state.projects[0].boards[0];
    board.permissions = { developer: {} } as never;
    expect(can(state, state.users[3], "createTask", state.projects[0], board.id)).toBe(true); // legacy action → default
    board.permissions = { developer: { createTask: false } } as never;
    expect(can(state, state.users[3], "createTask", state.projects[0], board.id)).toBe(false);
  });

  it("treats 'ดูทุก Project' as read-only", () => {
    const state = createSeed();
    state.settings.permissions.team_leader.viewAllProjects = true;
    const pt = state.tasks.find((t) => t.projectId === "P2")!;
    expect(() => as(state, "U3").addComment(pt.id, "แอบคอมเมนต์")).toThrow("สมาชิก");
    expect(() => as(state, "U3").updateTask(pt.id, { title: "x" })).toThrow();
    expect(() => as(state, "U3").moveTask(pt.id, "todo")).toThrow();
  });

  it("closes an account only after its projects have someone else in charge", () => {
    const state = createSeed();
    const admin = as(state, "U1");
    expect(() => admin.setUserActive("U2", false)).toThrow("เจ้าของโครงการ");
    admin.setUserActive("U4", false);
    expect(state.users.find((u) => u.id === "U4")!.active).toBe(false);
  });

  it("works out what an account role change does to project roles", () => {
    const state = createSeed();
    state.users.push({ id: "U7", name: "PM สอง", email: "pm2@parktalk.co", role: "project_manager", department: "", active: true, createdAt: "" });
    state.projects[0].members.push({ userId: "U7", projectRole: "manager" });
    state.projects[1].members.push({ userId: "U7", projectRole: "member" });
    const admin = as(state, "U1");

    expect(() => admin.updateUser("U2", { role: "developer" })).toThrow("โอนความเป็นเจ้าของ");
    admin.updateUser("U7", { role: "developer" });
    expect(roleIn(state, "P1", "U7")).toBe("leader");
    expect(state.auditLogs[1]).toMatchObject({ action: "member_role", entityId: "P1" });
    expect(state.notifications.some((n) => n.userId === "U2" && n.title.includes(state.projects[0].name))).toBe(true);

    admin.updateUser("U7", { role: "super_admin" });
    expect(state.projects.some((p) => p.members.some((m) => m.userId === "U7"))).toBe(false);
  });

  it("creates the creator's seat no higher than their account allows", () => {
    const state = createSeed();
    state.settings.permissions.team_leader.createProject = true;
    const created = as(state, "U3").createProject({ name: "ทีม Lead", key: "TLD", description: "", ownerId: "U2" });
    expect(created.members).toEqual([{ userId: "U2", projectRole: "manager" }, { userId: "U3", projectRole: "leader" }]);
  });

  it("saves the system matrix in one versioned batch with old → new in the Audit Log", () => {
    const state = createSeed();
    const admin = as(state, "U1");
    const before = permissionsVersion(state.settings.permissions);
    admin.setPermissions([
      { role: "team_leader", action: "viewAllProjects", value: true },
      { role: "project_manager", action: "viewAuditLog", value: true },
      { role: "developer", action: "createProject", value: false }, // unchanged — not logged
    ], before);
    expect(state.settings.permissions.team_leader.viewAllProjects).toBe(true);
    expect(state.auditLogs[0]).toMatchObject({ action: "permission", entityId: "permissions" });
    expect(state.auditLogs[0].detail.split("\n")).toEqual([
      "team_leader · viewAllProjects: ไม่อนุญาต → อนุญาต",
      "project_manager · viewAuditLog: ไม่อนุญาต → อนุญาต",
    ]);
    // Someone saved in between: the stale page is refused and nothing changes.
    expect(() => admin.setPermissions([{ role: "developer", action: "viewAllProjects", value: true }], before)).toThrow("ผู้อื่นแก้สิทธิ์");
    expect(state.settings.permissions.developer.viewAllProjects).toBe(false);
  });

  it("refuses locked cells, retired actions and non-admins", () => {
    const state = createSeed();
    const admin = as(state, "U1");
    const version = permissionsVersion(state.settings.permissions);
    expect(() => admin.setPermissions([{ role: "project_manager", action: "leadProjects", value: false }], version)).toThrow("ล็อก");
    expect(() => admin.setPermissions([{ role: "developer", action: "viewAuditLog", value: true }], version)).toThrow("ล็อก");
    expect(() => admin.setPermissions([{ role: "developer", action: "createTask", value: false }], version)).toThrow("บอร์ด");
    expect(() => as(state, "U2").setPermissions([{ role: "developer", action: "createProject", value: true }], version)).toThrow();
    expect(can(state, state.users[1], "leadProjects")).toBe(true);
    state.settings.permissions.developer.viewAuditLog = true; // a tampered row still cannot unlock it
    expect(can(state, state.users[3], "viewAuditLog")).toBe(false);
  });

  it("keeps the last Super Admin: nobody changes, closes or deletes their own account", () => {
    const state = createSeed();
    const admin = as(state, "U1");
    expect(() => admin.updateUser("U1", { role: "developer" })).toThrow();
    expect(() => admin.setUserActive("U1", false)).toThrow();
    expect(() => admin.deleteUser("U1")).toThrow();
  });

  it("applies a permission change on the very next command", () => {
    const state = createSeed();
    const lead = as(state, "U3");
    const version = permissionsVersion(state.settings.permissions);
    expect(() => lead.createProject({ name: "x", key: "XX", description: "", ownerId: "U2" })).toThrow();
    as(state, "U1").setPermissions([{ role: "team_leader", action: "createProject", value: true }], version);
    expect(lead.createProject({ name: "x", key: "XX", description: "", ownerId: "U2" }).key).toBe("XX");
  });
});

describe("permissions v3 — viewers and private projects", () => {
  const creds = { hash: (value: string) => value, verify: (value: string, hash: string) => value === hash };
  const as = (state: ReturnType<typeof createSeed>, userId: string) => createActions(state, userId, creds);
  const user = (state: ReturnType<typeof createSeed>, id: string) => state.users.find((u) => u.id === id)!;
  const project = (state: ReturnType<typeof createSeed>, id: string) => state.projects.find((p) => p.id === id)!;

  it("lets a viewer read the project but take no part in its work", () => {
    const state = createSeed();
    as(state, "U3").setMemberRole("P1", "U6", "viewer"); // a leader may hand out viewer
    const viewer = as(state, "U6");
    expect(canViewProject(state, user(state, "U6"), project(state, "P1"))).toBe(true);
    expect(can(state, user(state, "U6"), "createTask", project(state, "P1"))).toBe(false);
    expect(() => viewer.addComment("PT-1", "สวัสดี")).toThrow("ผู้ชม");
    expect(() => viewer.moveTask("PT-1", "in_progress")).toThrow();
    expect(() => as(state, "U3").assignTask("PT-3", "U6", "")).toThrow("สมาชิก");
    expect(() => as(state, "U3").updateTask("PT-1", { reviewerId: "U6" })).toThrow();
  });

  it("frees the work of someone made a viewer", () => {
    const state = createSeed();
    as(state, "U3").updateTask("PT-1", { reviewerId: "U6" });
    as(state, "U2").setMemberRole("P1", "U6", "viewer");
    expect(state.tasks.find((t) => t.id === "PT-1")!.reviewerId).toBeNull();
    expect(state.tasks.filter((t) => t.projectId === "P1" && t.status !== "done" && t.assigneeId === "U6")).toEqual([]);
  });

  it("never makes the owner a viewer", () => {
    const state = createSeed();
    expect(() => as(state, "U1").setMemberRole("P1", "U2", "viewer")).toThrow("เจ้าของ");
  });

  it("hides a private project from 'ดูทุก Project' but not from its members or Super Admin", () => {
    const state = createSeed();
    state.settings.permissions.developer.viewAllProjects = true;
    const outsider = user(state, "U6"); // not in P2
    outsider.favoriteProjectIds = ["P2"];
    expect(canViewProject(state, outsider, project(state, "P2"))).toBe(true);
    expect(() => as(state, "U4").updateProject("P2", { private: true })).toThrow(); // a plain member may not
    as(state, "U2").updateProject("P2", { private: true });
    expect(canViewProject(state, outsider, project(state, "P2"))).toBe(false);
    expect(outsider.favoriteProjectIds).toEqual([]);
    expect(canViewProject(state, user(state, "U4"), project(state, "P2"))).toBe(true);
    expect(canViewProject(state, user(state, "U1"), project(state, "P2"))).toBe(true);
  });

  it("explains, for the admin's view-as page, why a project is or is not seen", () => {
    const state = createSeed();
    state.settings.permissions.developer.viewAllProjects = true;
    expect(projectAccess(state, user(state, "U1"), project(state, "P2")).reason).toMatch("Super Admin");
    expect(projectAccess(state, user(state, "U4"), project(state, "P2"))).toMatchObject({ visible: true, reason: expect.stringContaining("สมาชิก") });
    expect(projectAccess(state, user(state, "U6"), project(state, "P2"))).toMatchObject({ visible: true, reason: expect.stringContaining("ดูทุก Project") });
    project(state, "P2").private = true;
    expect(projectAccess(state, user(state, "U6"), project(state, "P2"))).toMatchObject({ visible: false, reason: expect.stringContaining("ส่วนตัว") });
    // the page and the rule it explains never disagree
    for (const u of state.users) for (const p of state.projects) expect(projectAccess(state, u, p).visible).toBe(canViewProject(state, u, p) && u.active);
  });
});
