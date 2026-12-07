import { useSyncExternalStore } from "react";
import { apiLogin, getSessionToken, getToken, replaceToken, request, setToken, TOKEN_KEY } from "./api";
import { DEFAULT_PERMISSIONS } from "./constants";
import type { createActions } from "./domain";
import type { Attachment, Database, User } from "./types";

export type { TaskInput, TaskPatch, ProjectInput, UserInput } from "./domain";
export { isInvolved, canReview } from "./permissions";

const emptyDb: Database = {
  version: 3, users: [], projects: [], tasks: [], notifications: [], emails: [],
  auditLogs: [], sentKeys: [], counters: {},
  settings: {
    companyName: "ParkTalk", emailDomain: "", reminderHours: [24, 48],
    overdueRepeatHours: 24, escalateAfterHours: 48, emailEnabled: false,
    workingHoursOnly: false, workStart: "09:00", workEnd: "18:00",
    permissions: DEFAULT_PERMISSIONS,
  },
};

type Workspace = { db: Database; userId: string };
let workspace: Workspace | null = null;
let pending: Promise<unknown> = Promise.resolve();
let generation = 0;
let loading = Boolean(getToken());
let sessionError = "";
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit() {
  listeners.forEach((listener) => listener());
}

export function useDb() {
  return useSyncExternalStore(subscribe, () => workspace?.db ?? emptyDb);
}

export function useCurrentUser(): User | null {
  return useSyncExternalStore(subscribe, () => workspace?.db.users.find((u) => u.id === workspace?.userId) ?? null);
}

export function useSessionLoading() {
  return useSyncExternalStore(subscribe, () => loading);
}

export function useSessionError() {
  return useSyncExternalStore(subscribe, () => sessionError);
}

export async function restoreSession() {
  if (!getToken() || workspace) return;
  const current = generation;
  loading = true;
  sessionError = "";
  emit();
  try {
    const data = await request<Workspace>("/workspace");
    if (generation === current) workspace = data;
  } catch (error) {
    if (generation !== current) return;
    if (getToken()) sessionError = (error as Error).message;
  } finally {
    if (generation === current) {
      loading = false;
      emit();
    }
  }
}

export async function login(email: string, password: string, remember = false): Promise<User> {
  logout();
  const current = generation;
  const { token } = await apiLogin(email, password);
  if (current !== generation) throw new Error("เซสชันเปลี่ยน กรุณาเข้าสู่ระบบอีกครั้ง");
  setToken(token, remember);
  try {
    const data = await request<Workspace>("/workspace");
    if (current !== generation) throw new Error("เซสชันเปลี่ยน กรุณาเข้าสู่ระบบอีกครั้ง");
    const user = data.db.users.find((entry) => entry.id === data.userId);
    if (!user) throw new Error("ไม่พบบัญชีผู้ใช้");
    workspace = data;
    emit();
    return user;
  } catch (error) {
    if (current === generation) logout();
    throw error;
  }
}

export function refreshWorkspace() {
  if (!workspace || !getToken()) return;
  const current = generation;
  const refresh = pending.then(async () => {
    if (current !== generation) return;
    try {
      const data = await request<Workspace>("/workspace");
      if (current === generation) {
        workspace = data;
        emit();
      }
    } catch {
      if (current === generation && !getToken()) logout();
    }
  });
  pending = refresh;
}

export function logout() {
  generation++;
  workspace = null;
  loading = false;
  sessionError = "";
  setToken(null);
  emit();
}

type Actions = ReturnType<typeof createActions>;

function action<K extends keyof Actions>(name: K) {
  return (...args: Parameters<Actions[K]>) => mutateWorkspace<ReturnType<Actions[K]>>(`/workspace/actions/${name}`, {
    body: JSON.stringify(args),
  });
}

export function uploadTaskFile(taskId: string, file: File, asCover = false) {
  return mutateWorkspace<Attachment>(`/workspace/tasks/${encodeURIComponent(taskId)}/files${asCover ? "?cover=1" : ""}`, {
    headers: { "Content-Type": "application/octet-stream", "X-File-Name": encodeURIComponent(file.name) },
    body: file,
  });
}

function mutateWorkspace<T>(path: string, options: RequestInit) {
    const current = generation;
    const result = pending.then(async () => {
      if (generation !== current || !workspace) throw new Error("กรุณาเข้าสู่ระบบ");
      try {
        const response = await request<Workspace & { result: T; token?: string }>(path, {
          method: "POST",
          ...options,
        });
        if (generation !== current) throw new Error("เซสชันเปลี่ยน กรุณาเข้าสู่ระบบอีกครั้ง");
        if (response.token) replaceToken(response.token);
        workspace = { db: response.db, userId: response.userId };
        emit();
        return response.result;
      } catch (error) {
        if (current === generation && !getToken()) logout();
        throw error;
      }
    });
    pending = result.catch(() => undefined);
    return result;
}

if (typeof window !== "undefined") {
  try { localStorage.removeItem("parktalk_session"); } catch { /* storage is unavailable */ }
  window.addEventListener("storage", (event) => {
    try {
      if (event.storageArea !== window.localStorage || getSessionToken()) return;
    } catch {
      return;
    }
    if (event.key === TOKEN_KEY || event.key === null) {
      generation++;
      workspace = null;
      loading = false;
      sessionError = "";
      emit();
      void restoreSession();
    }
  });
}

export const createTask = action("createTask");
export const updateTask = action("updateTask");
export const deleteTask = action("deleteTask");
export const assignTask = action("assignTask");
export const claimTask = action("claimTask");
export const changeDueDate = action("changeDueDate");
export const moveTask = action("moveTask");
export const moveTaskToList = action("moveTaskToList");
export const createBoardList = action("createBoardList");
export const renameBoardList = action("renameBoardList");
export const deleteBoardList = action("deleteBoardList");
export const setListColor = action("setListColor");
export const reorderList = action("reorderList");
export const addChecklistItem = action("addChecklistItem");
export const toggleChecklistItem = action("toggleChecklistItem");
export const removeChecklistItem = action("removeChecklistItem");
export const addAttachment = action("addAttachment");
export const removeAttachment = action("removeAttachment");
export const setTaskCover = action("setTaskCover");
export const addComment = action("addComment");
export const createProject = action("createProject");
export const updateProject = action("updateProject");
export const deleteProject = action("deleteProject");
export const addMember = action("addMember");
export const setMemberRole = action("setMemberRole");
export const removeMember = action("removeMember");
export const createBoard = action("createBoard");
export const deleteBoard = action("deleteBoard");
export const createUser = action("createUser");
export const setFavoriteProject = action("setFavoriteProject");
export const updateProfile = action("updateProfile");
export const updateProfileAvatar = action("updateProfileAvatar");
export const changePassword = action("changePassword");
export const updateUser = action("updateUser");
export const setUserActive = action("setUserActive");
export const deleteUser = action("deleteUser");
export const resetPassword = action("resetPassword");
export const updateSettings = action("updateSettings");
export const setPermission = action("setPermission");
export const setPermissions = action("setPermissions");
export const setBoardPermission = action("setBoardPermission");
export const markRead = action("markRead");
export const markAllRead = action("markAllRead");
