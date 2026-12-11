import type { Action, BoardAction, Priority, ProjectAction, ProjectRole, Role, SystemAction, TaskStatus, TimeStatus, Recurrence } from "./types.js";

export const ROLE_LABEL: Record<Role, string> = {
  super_admin: "Super Admin",
  project_manager: "Project Manager",
  team_leader: "Team Leader",
  developer: "Developer",
};

export const ROLES: Role[] = ["super_admin", "project_manager", "team_leader", "developer"];
export const CONFIGURABLE_ROLES = ROLES.filter((role) => role !== "super_admin");

/** Project roles are named in Thai so they are not mistaken for the account roles above. */
export const PROJECT_ROLE_LABEL: Record<ProjectRole, string> = {
  manager: "ผู้ดูแลโครงการ",
  leader: "หัวหน้าทีม",
  member: "สมาชิก",
  viewer: "ผู้ชม",
};
export const PROJECT_ROLES: ProjectRole[] = ["manager", "leader", "member", "viewer"];

export const SYSTEM_ACTIONS: SystemAction[] = ["createProject", "viewAllProjects", "viewAuditLog", "leadProjects"];

export const SYSTEM_ACTION_HINT: Record<SystemAction, string> = {
  createProject: "เปิดโครงการใหม่ได้ และเป็นผู้ดูแลของโครงการที่ตัวเองสร้าง",
  viewAllProjects: "เห็นโครงการที่ไม่ได้เป็นสมาชิกแบบอ่านอย่างเดียว — คอมเมนต์ ย้ายการ์ด หรือแก้ไขไม่ได้",
  viewAuditLog: "ดูประวัติการเปลี่ยนแปลงของโครงการและงานที่ตัวเองมองเห็น",
  leadProjects: "ถูกแต่งตั้งเป็นผู้ดูแลโครงการได้ (บทบาทในโครงการตั้งที่หน้าโครงการ)",
};

/**
 * Cells of the system matrix that cannot be changed, with the reason shown in
 * the page. Super Admin holds every permission and is not listed here.
 */
export const LOCKED_SYSTEM_PERMISSIONS: Partial<Record<Role, Partial<Record<SystemAction, { value: boolean; reason: string }>>>> = {
  project_manager: {
    leadProjects: { value: true, reason: "Project Manager เป็นเจ้าของโครงการได้ จึงต้องเป็นผู้ดูแลโครงการได้เสมอ" },
  },
  team_leader: {
    viewAuditLog: { value: false, reason: "สงวนไว้สำหรับ Project Manager ขึ้นไป" },
  },
  developer: {
    viewAuditLog: { value: false, reason: "สงวนไว้สำหรับ Project Manager ขึ้นไป" },
  },
};

export const PROJECT_ACTION_LABEL: Record<ProjectAction, string> = {
  editProject: "แก้ไขข้อมูลโครงการ",
  transferOwnership: "โอนความเป็นเจ้าของ",
  deleteProject: "ลบโครงการ",
  createBoard: "สร้างบอร์ด",
  deleteBoard: "ลบบอร์ด",
  configureBoards: "ตั้งสิทธิ์และลิสต์ของบอร์ด",
  manageMembers: "เชิญและถอดสมาชิก",
};
export const PROJECT_ACTIONS = Object.keys(PROJECT_ACTION_LABEL) as ProjectAction[];

/** What each project role may do inside its project (Super Admin may do all of it). */
export const PROJECT_ROLE_ACTIONS: Record<ProjectRole, readonly ProjectAction[]> = {
  manager: ["editProject", "createBoard", "deleteBoard", "configureBoards", "manageMembers"],
  leader: ["createBoard", "manageMembers"],
  member: [],
  viewer: [],
};

export const STATUS_LABEL: Record<TaskStatus, string> = {
  open: "Open",
  todo: "To Do",
  in_progress: "In Progress",
  review: "Review",
  testing: "Testing",
  deploy: "Deploy",
  done: "Done",
  standby: "Standby",
  documents: "Documents",
};

export const LIST_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

export const DEFAULT_LIST_COLORS: Record<TaskStatus, string> = {
  open: "#94a3b8",
  todo: "#818cf8",
  in_progress: "#38bdf8",
  review: "#c084fc",
  testing: "#fbbf24",
  deploy: "#fb923c",
  done: "#4ade80",
  standby: "#64748b",
  documents: "#2dd4bf",
};

/** Column subtitle: "{n} …" */
export const STATUS_TH: Record<TaskStatus, string> = {
  open: "งานรอคัดกรอง",
  todo: "งานรอเริ่ม",
  in_progress: "งานกำลังดำเนินการ",
  review: "งานรอตรวจสอบ",
  testing: "งานทดสอบระบบ",
  deploy: "งานรอขึ้นระบบ",
  done: "งานเสร็จสิ้น",
  standby: "งานรอความพร้อม",
  documents: "เอกสาร / คู่มือ",
};

export const STATUS_ORDER: TaskStatus[] = [
  "open",
  "todo",
  "in_progress",
  "review",
  "testing",
  "deploy",
  "done",
  "standby",
  "documents",
];

/** Position in the delivery flow; side lists (Standby, Documents) are outside it. */
export const STAGE: Partial<Record<TaskStatus, number>> = {
  open: 0,
  todo: 1,
  in_progress: 2,
  review: 3,
  testing: 4,
  deploy: 5,
  done: 6,
};

/** Lists a new card may start in (later lists must be reached through Review). */
export const CREATABLE_STATUSES: TaskStatus[] = ["open", "todo", "in_progress", "standby", "documents"];

/** Lists the deadline monitor ignores. */
export const UNTIMED_STATUSES: TaskStatus[] = ["done", "documents"];

export const LABELS: { key: string; name: string; bar: string; chip: string }[] = [
  { key: "frontend", name: "Frontend", bar: "bg-sky-400", chip: "bg-sky-400/15 text-sky-300 theme-light:text-sky-800" },
  { key: "backend", name: "Backend", bar: "bg-emerald-400", chip: "bg-emerald-400/15 text-emerald-300 theme-light:text-emerald-800" },
  { key: "uiux", name: "UI/UX", bar: "bg-fuchsia-400", chip: "bg-fuchsia-400/15 text-fuchsia-300 theme-light:text-fuchsia-800" },
  { key: "qa", name: "QA / Test", bar: "bg-amber-400", chip: "bg-amber-400/15 text-amber-300 theme-light:text-amber-800" },
  { key: "devops", name: "DevOps", bar: "bg-violet-400", chip: "bg-violet-400/15 text-violet-300 theme-light:text-violet-800" },
  { key: "bug", name: "Bug", bar: "bg-rose-500", chip: "bg-rose-500/15 text-rose-300 theme-light:text-rose-800" },
  { key: "docs", name: "Docs", bar: "bg-slate-300", chip: "bg-slate-300/15 text-slate-200 theme-light:text-slate-800" },
];

export const labelOf = (key: string) => LABELS.find((l) => l.key === key);

export const PRIORITY_LABEL: Record<Priority, string> = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low",
};

export const PRIORITY_RANK: Record<Priority, number> = { critical: 0, high: 1, medium: 2, low: 3 };
export const PRIORITIES: Priority[] = ["critical", "high", "medium", "low"];

export const TIME_STATUS_LABEL: Record<TimeStatus, string> = {
  on_track: "On Track",
  due_soon: "Due Soon",
  overdue: "Overdue",
  none: "—",
};

export const RECURRENCE_LABEL: Record<Recurrence, string> = {
  none: "ไม่เกิดซ้ำ",
  daily: "ทุกวัน",
  weekly: "ทุกสัปดาห์",
  monthly: "ทุกเดือน",
};

export const ACTION_LABEL: Record<Action, string> = {
  manageUsers: "จัดการบัญชีบริษัท",
  createProject: "สร้าง Project",
  createTask: "สร้าง Task",
  editOthersTask: "แก้งานผู้อื่น",
  assignTask: "มอบหมาย/โยกย้าย",
  selfAssign: "รับงานด้วยตนเอง",
  updateOwnTask: "อัปเดตงานที่รับ",
  changeDueDate: "เปลี่ยน Due Date",
  reviewClose: "ตรวจรับและปิดงาน",
  viewAllProjects: "ดูทุก Project",
  viewAuditLog: "ดูประวัติการเปลี่ยนแปลง",
  leadProjects: "เป็นผู้ดูแลโครงการได้",
};

export const ACTIONS: Action[] = Object.keys(ACTION_LABEL) as Action[];

/** Default matrix from the planning document, section 5. */
export const DEFAULT_PERMISSIONS: Record<Role, Record<Action, boolean>> = {
  super_admin: Object.fromEntries(ACTIONS.map((a) => [a, true])) as Record<Action, boolean>,
  project_manager: {
    manageUsers: false,
    createProject: true,
    createTask: true,
    editOthersTask: true,
    assignTask: true,
    selfAssign: true,
    updateOwnTask: true,
    changeDueDate: true,
    reviewClose: true,
    viewAllProjects: false,
    viewAuditLog: false,
    leadProjects: true,
  },
  team_leader: {
    manageUsers: false,
    createProject: false,
    createTask: true,
    editOthersTask: true,
    assignTask: true,
    selfAssign: true,
    updateOwnTask: true,
    changeDueDate: true,
    reviewClose: true,
    viewAllProjects: false,
    viewAuditLog: false,
    leadProjects: false,
  },
  developer: {
    manageUsers: false,
    createProject: false,
    createTask: true,
    editOthersTask: false,
    assignTask: false,
    selfAssign: true,
    updateOwnTask: true,
    changeDueDate: false,
    reviewClose: false,
    viewAllProjects: false,
    viewAuditLog: false,
    leadProjects: false,
  },
};

/**
 * Board actions that existed before boards stored every action explicitly. A
 * board missing one of these falls back to DEFAULT_PERMISSIONS; any action added
 * later is denied until the board's manager turns it on, so a new permission
 * never switches itself on across existing boards.
 */
export const LEGACY_BOARD_ACTIONS: readonly BoardAction[] = [
  "createTask", "editOthersTask", "assignTask", "selfAssign", "updateOwnTask", "changeDueDate", "reviewClose",
];

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const IMAGE_ATTACHMENT_EXTENSION = /\.(png|jpe?g|gif|webp|bmp|avif)$/i;
