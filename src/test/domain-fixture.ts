import { createActions } from "@/lib/parktalk/domain";
import { createSeed } from "./fixtures";

let db = createSeed();
let userId = "";

export function getDb() { return db; }
export function resetDemoData() { db = createSeed(); }
export function logout() { userId = ""; }
export function login(email: string, password: string) {
  const user = db.users.find((entry) => entry.email === email && entry.active && entry.password === password);
  if (!user) throw new Error("Invalid credentials");
  userId = user.id;
  return user;
}

type Actions = ReturnType<typeof createActions>;
const credentials = { hash: (value: string) => value, verify: (value: string, hash: string) => value === hash };

function action<K extends keyof Actions>(name: K) {
  return (...args: Parameters<Actions[K]>) => {
    const next = structuredClone(db);
    const invoke = createActions(next, userId, credentials)[name] as (...params: Parameters<Actions[K]>) => ReturnType<Actions[K]>;
    const result = invoke(...args);
    db = next;
    return result;
  };
}

export const assignTask = action("assignTask");
export const changePassword = action("changePassword");
export const claimTask = action("claimTask");
export const createTask = action("createTask");
export const deleteProject = action("deleteProject");
export const deleteUser = action("deleteUser");
export const moveTask = action("moveTask");
export const resetPassword = action("resetPassword");
export const setBoardPermission = action("setBoardPermission");
export const setPermissions = action("setPermissions");
export const setListColor = action("setListColor");
export const updateTask = action("updateTask");
export const updateSettings = action("updateSettings");
export const updateProfile = action("updateProfile");
export const updateUser = action("updateUser");
