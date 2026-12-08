import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { CalendarRange, FolderKanban, Plus, Trash2, UserPlus, Users } from "lucide-react";
import AppLayout from "@/components/parktalk/AppLayout";
import { UserAvatar } from "@/components/parktalk/UserAvatar";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { PROJECT_ROLE_LABEL, ROLE_LABEL } from "@/lib/parktalk/constants";
import { assignableProjectRoles, can, canDeleteProject, canInProject, projectRoleCeiling, outranks, visibleProjects } from "@/lib/parktalk/permissions";
import { run } from "@/lib/parktalk/run";
import { addMember, createProject, deleteBoard, deleteProject, removeMember, setMemberRole, updateProject, useCurrentUser, useDb } from "@/lib/parktalk/store";
import { Switch } from "@/components/ui/switch";
import { fmtDate, timeStatus } from "@/lib/parktalk/time";
import type { ProjectRole, User } from "@/lib/parktalk/types";

export default function Projects() {
  const db = useDb();
  const me = useCurrentUser();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const projects = useMemo(() => visibleProjects(db, me), [db, me]);
  const deleteTarget = projects.find((project) => project.id === deleteId && canDeleteProject(me, project));
  const manageId = params.get("manage");
  if (!me) return null;
  const canCreate = can(db, me, "createProject");

  return (
    <AppLayout
      title="โครงการทั้งหมด"
      subtitle={projects.length > 0 ? `${projects.length} โครงการที่คุณเข้าถึงได้` : undefined}
      actions={
        canCreate && projects.length > 0 && (
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" /> สร้างโครงการ
          </Button>
        )
      }
    >
      {projects.length === 0 ? (
        <Card className="flex flex-col items-center px-6 py-12 text-center sm:py-16">
          <div className="mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary">
            <FolderKanban className="h-7 w-7" aria-hidden="true" />
          </div>
          <h2 className="text-xl font-semibold">
            {canCreate ? "เริ่มต้นด้วยโครงการแรก" : "คุณยังไม่ได้เข้าร่วมโครงการ"}
          </h2>
          <p className="mt-2 max-w-sm text-sm leading-relaxed text-foreground/75 sm:text-base">
            {canCreate
              ? "สร้างโครงการเพื่อเริ่มจัดงานบนบอร์ดและเพิ่มสมาชิกทีม"
              : "ติดต่อผู้จัดการโครงการที่คุณต้องการเข้าร่วม เพื่อให้เพิ่มคุณเป็นสมาชิก"}
          </p>
          {canCreate && (
            <Button className="mt-6" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" /> สร้างโครงการ
            </Button>
          )}
        </Card>
      ) : (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {projects.map((p) => {
            const tasks = db.tasks.filter((t) => t.projectId === p.id);
            const done = tasks.filter((t) => t.status === "done").length;
            const open = tasks.filter((t) => t.status !== "done" && t.status !== "documents").length;
            const overdue = tasks.filter((t) => timeStatus(t, db.settings) === "overdue").length;
            const owner = db.users.find((u) => u.id === p.ownerId);
            return (
              <Card key={p.id} className="p-5 space-y-4 shadow-card flex flex-col">
                <div className="flex items-start gap-3">
                  <div className="min-w-10 h-10 rounded-lg bg-primary/10 px-2 grid place-items-center text-primary font-bold text-sm shrink-0">{p.key}</div>
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold leading-tight truncate">{p.name}</h2>
                    {p.archived && <span className="mt-1 inline-block rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">เก็บถาวร</span>}
                    {p.description && <p className="text-sm text-muted-foreground line-clamp-2">{p.description}</p>}
                  </div>
                </div>
                <div className="text-xs text-muted-foreground space-y-1">
                  {(p.startDate || p.endDate) && (
                    <div className="flex items-center gap-1.5"><CalendarRange className="h-3.5 w-3.5" />{fmtDate(p.startDate)} – {fmtDate(p.endDate)}</div>
                  )}
                  <div>เจ้าของโครงการ {owner?.name ?? "—"} · {p.boards.length} บอร์ด</div>
                </div>
                <div className="space-y-1">
                  <div className="flex flex-wrap justify-between gap-1 text-sm">
                    <span className="font-medium">งานค้าง {open}</span>
                    <span className={overdue > 0 ? "font-semibold text-red-400 theme-light:text-red-800" : "text-muted-foreground"}>เลยกำหนด {overdue}</span>
                  </div>
                  <Progress value={tasks.length ? (done / tasks.length) * 100 : 0} className="h-2" />
                  <p className="text-xs text-muted-foreground">เสร็จแล้ว {done} จาก {tasks.length} รายการ</p>
                </div>
                <div className="flex -space-x-2">
                  {p.members.slice(0, 7).map((m) => <UserAvatar key={m.userId} user={db.users.find((u) => u.id === m.userId)} size="xs" className="ring-2 ring-card" />)}
                </div>
                <div className="flex gap-2 mt-auto pt-2">
                  <Button size="sm" className="flex-1" onClick={() => navigate(`/projects/${p.id}/board`)}>
                    <FolderKanban className="h-4 w-4" /> เปิดบอร์ด
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setParams({ manage: p.id })}>
                    <Users className="h-4 w-4" /> สมาชิก
                  </Button>
                  {canDeleteProject(me, p) && (
                    <Button size="icon" variant="outline" className="h-9 w-9 shrink-0 text-destructive" aria-label={`ลบโครงการ ${p.name}`} onClick={() => setDeleteId(p.id)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
      <CreateProjectDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={(id) => navigate(`/projects/${id}/board`)} />
      <ManageProjectDialog projectId={manageId} onClose={() => setParams({})} />
      {deleteTarget && (
        <AlertDialog open onOpenChange={(open) => !open && setDeleteId(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>ลบโครงการ {deleteTarget.name}?</AlertDialogTitle>
              <AlertDialogDescription>
                โครงการนี้และบอร์ด {deleteTarget.boards.length} บอร์ด รวมถึงงาน {db.tasks.filter((task) => task.projectId === deleteTarget.id).length} รายการ จะถูกลบถาวร
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
              <Button variant="destructive" onClick={async () => {
                if (await run(() => deleteProject(deleteTarget.id), "ลบโครงการแล้ว")) setDeleteId(null);
              }}>ยืนยันลบโครงการ</Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </AppLayout>
  );
}

function CreateProjectDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (id: string) => void }) {
  const db = useDb();
  const me = useCurrentUser();
  const [form, setForm] = useState({ name: "", key: "", description: "", ownerId: "" });
  useEffect(() => {
    if (open) setForm({ name: "", key: "", description: "", ownerId: me?.id ?? "" });
  }, [open, me?.id]);
  const owners = db.users.filter((u) => u.active && (u.role === "project_manager" || u.role === "super_admin"));
  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    let id = "";
    if (await run(async () => { id = (await createProject(form)).id; }, "สร้างโครงการแล้ว")) {
      onOpenChange(false);
      onCreated(id);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>สร้างโครงการใหม่</DialogTitle>
          <DialogDescription>แต่ละโครงการเริ่มต้นด้วยบอร์ด Main และเพิ่มบอร์ดได้ภายหลัง</DialogDescription>
        </DialogHeader>
        <form id="project-form" onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-[1fr_7rem] gap-3">
            <div className="space-y-2">
              <Label htmlFor="p-name">ชื่อโครงการ *</Label>
              <Input id="p-name" value={form.name} onChange={(e) => set("name", e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="p-key">รหัส *</Label>
              <Input id="p-key" value={form.key} maxLength={5} onChange={(e) => set("key", e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))} placeholder="WEB" />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="p-desc">รายละเอียด</Label>
            <Textarea id="p-desc" rows={2} value={form.description} onChange={(e) => set("description", e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="p-owner">เจ้าของโครงการ</Label>
            <Select value={form.ownerId} onValueChange={(v) => set("ownerId", v)}>
              <SelectTrigger id="p-owner"><SelectValue /></SelectTrigger>
              <SelectContent>{owners.map((u) => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>ยกเลิก</Button>
          <Button type="submit" form="project-form" disabled={!form.name.trim() || form.key.length < 2}>สร้างโครงการ</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ManageProjectDialog({ projectId, onClose }: { projectId: string | null; onClose: () => void }) {
  const db = useDb();
  const me = useCurrentUser();
  const project = db.projects.find((p) => p.id === projectId);
  const [newUser, setNewUser] = useState("");
  const [newRole, setNewRole] = useState<ProjectRole>("member");
  const [confirm, setConfirm] = useState<{ kind: "member" | "board"; id: string; name: string } | null>(null);
  if (!project || !me) return null;
  // Roles I may hand out here; a role is offered to someone only up to what their account may hold.
  const assignable = assignableProjectRoles(me, project);
  const rolesFor = (user: User | undefined) => assignable.filter((role) => !user || !outranks(role, projectRoleCeiling(db, user.role)));
  const canInvite = assignable.length > 0;
  const canDeleteBoards = canInProject(me, project, "deleteBoard");
  const canEdit = canInProject(me, project, "editProject");
  const confirmLoad = confirm?.kind === "member"
    ? db.tasks.filter((t) => t.projectId === project.id && t.status !== "done" &&
      (t.assigneeId === confirm.id || t.reviewerId === confirm.id || t.collaboratorIds.includes(confirm.id))).length
    : 0;
  const confirmLists = confirm?.kind === "board" ? project.boards.find((b) => b.id === confirm.id)?.lists?.length ?? 0 : 0;
  const outsiders = db.users.filter((u) => u.active && u.role !== "super_admin" && !project.members.some((m) => m.userId === u.id));
  const selectedOutsider = outsiders.find((u) => u.id === newUser);
  const newRoles = rolesFor(selectedOutsider);
  const roleToAdd = newRoles.includes(newRole) ? newRole : "member";

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>สมาชิกและบอร์ด · {project.name}</DialogTitle>
          <DialogDescription>พนักงานหนึ่งคนอยู่ได้หลายโครงการ — ผู้ชมอ่านได้อย่างเดียว · ถอดสมาชิกหรือเปลี่ยนเป็นผู้ชมแล้ว งานที่ค้างจะกลับเป็น "ยังไม่มอบหมาย"</DialogDescription>
        </DialogHeader>
        <ul className="divide-y">
          {project.members.map((m) => {
            const u = db.users.find((x) => x.id === m.userId);
            if (!u) return null;
            const load = db.tasks.filter((t) => t.projectId === project.id && t.assigneeId === u.id && !["done", "documents"].includes(t.status)).length;
            // The owner, myself, and anyone ranked above what I may hand out are not mine to change.
            const manageable = assignable.includes(m.projectRole) && m.userId !== project.ownerId && m.userId !== me.id;
            return (
              <li key={m.userId} className="flex items-center gap-3 py-2">
                <UserAvatar user={u} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold truncate">{u.name} {!u.active && <span className="text-xs text-muted-foreground">(ปิดบัญชี)</span>}</div>
                  <div className="text-xs text-muted-foreground truncate">{ROLE_LABEL[u.role]} · งานค้าง {load}</div>
                </div>
                {manageable && rolesFor(u).length > 1 ? (
                  <Select value={m.projectRole} onValueChange={(v) => run(() => setMemberRole(project.id, u.id, v as ProjectRole), "เปลี่ยนบทบาทแล้ว")}>
                    <SelectTrigger className="h-8 w-40 text-xs" aria-label={`บทบาทในโครงการของ ${u.name}`}><SelectValue /></SelectTrigger>
                    <SelectContent>{[...new Set([m.projectRole, ...rolesFor(u)])].map((r) => <SelectItem key={r} value={r}>{PROJECT_ROLE_LABEL[r]}</SelectItem>)}</SelectContent>
                  </Select>
                ) : (
                  <span className="text-xs rounded-full bg-muted px-2 py-0.5">{m.userId === project.ownerId ? `เจ้าของ · ${PROJECT_ROLE_LABEL[m.projectRole]}` : PROJECT_ROLE_LABEL[m.projectRole]}</span>
                )}
                {manageable && (
                  <Button size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground hover:text-destructive" aria-label={`ถอด ${u.name}`} onClick={() => setConfirm({ kind: "member", id: u.id, name: u.name })}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
        {canInvite && outsiders.length > 0 && (
          <div className="flex flex-wrap gap-2 items-end border-t pt-4">
            <div className="space-y-2 flex-1 min-w-40">
              <Label>เพิ่มสมาชิก</Label>
              <Select value={selectedOutsider?.id ?? ""} onValueChange={setNewUser}>
                <SelectTrigger><SelectValue placeholder="เลือกพนักงาน" /></SelectTrigger>
                <SelectContent>{outsiders.map((u) => <SelectItem key={u.id} value={u.id}>{u.name} · {u.department}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            {newRoles.length > 1 && (
              <Select value={roleToAdd} onValueChange={(v) => setNewRole(v as ProjectRole)}>
                <SelectTrigger className="w-40" aria-label="บทบาทในโครงการ"><SelectValue /></SelectTrigger>
                <SelectContent>{newRoles.map((r) => <SelectItem key={r} value={r}>{PROJECT_ROLE_LABEL[r]}</SelectItem>)}</SelectContent>
              </Select>
            )}
            <Button disabled={!selectedOutsider} onClick={async () => {
              if (selectedOutsider && await run(() => addMember(project.id, selectedOutsider.id, roleToAdd), "เพิ่มสมาชิกแล้ว")) {
                setNewUser("");
              }
            }}>
              <UserPlus className="h-4 w-4" /> เพิ่ม
            </Button>
          </div>
        )}
        <div className="border-t pt-4 space-y-2">
          <h3 className="text-sm font-semibold">บอร์ด</h3>
          <ul className="flex flex-wrap gap-2">
            {project.boards.map((b) => (
              <li key={b.id} className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-sm">
                {b.name}
                {canDeleteBoards && project.boards.length > 1 && (
                  <button className="text-muted-foreground hover:text-destructive" aria-label={`ลบบอร์ด ${b.name}`} onClick={() => setConfirm({ kind: "board", id: b.id, name: b.name })}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
        {canEdit && <ProjectDetailsForm key={project.id} projectId={project.id} />}
      </DialogContent>
      {confirm && (
        <AlertDialog open onOpenChange={(open) => !open && setConfirm(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{confirm.kind === "member" ? `ถอด ${confirm.name} ออกจากโครงการ?` : `ลบบอร์ด ${confirm.name}?`}</AlertDialogTitle>
              <AlertDialogDescription>
                {confirm.kind === "member"
                  ? confirmLoad > 0
                    ? `${confirm.name} มีงานที่ยังไม่ปิด ${confirmLoad} รายการในโครงการนี้ งานจะกลับเป็น "ยังไม่มอบหมาย" และถูกนำออกจากผู้ตรวจรับ/ผู้ร่วมงาน`
                    : `${confirm.name} จะไม่เห็นโครงการนี้อีก`
                  : confirmLists > 0
                    ? `ลิสต์ที่สร้างเองในบอร์ดนี้ ${confirmLists} ลิสต์จะถูกลบด้วย การลบนี้ย้อนกลับไม่ได้`
                    : "การลบนี้ย้อนกลับไม่ได้"}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
              <Button variant="destructive" onClick={async () => {
                const ok = confirm.kind === "member"
                  ? await run(() => removeMember(project.id, confirm.id), `ถอด ${confirm.name} แล้ว`)
                  : await run(() => deleteBoard(project.id, confirm.id), "ลบบอร์ดแล้ว");
                if (ok) setConfirm(null);
              }}>
                {confirm.kind === "member" ? "ถอดสมาชิก" : "ลบบอร์ด"}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </Dialog>
  );
}

/** Name, description, dates, owner and archive state of a project. */
function ProjectDetailsForm({ projectId }: { projectId: string }) {
  const db = useDb();
  const me = useCurrentUser();
  const project = db.projects.find((p) => p.id === projectId)!;
  const canTransfer = canInProject(me, project, "transferOwnership");
  const initial = () => ({
    name: project.name,
    description: project.description,
    startDate: project.startDate?.slice(0, 10) ?? "",
    endDate: project.endDate?.slice(0, 10) ?? "",
    ownerId: project.ownerId,
    archived: project.archived,
    private: project.private ?? false,
  });
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const owners = db.users.filter((u) => u.active && (u.role === "project_manager" || u.role === "super_admin"));
  const datesInvalid = !!form.startDate && !!form.endDate && form.endDate < form.startDate;
  const changed = JSON.stringify(form) !== JSON.stringify(initial());
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.name.trim() || datesInvalid || saving) return;
    setSaving(true);
    try {
      await run(() => updateProject(project.id, {
        name: form.name.trim(),
        description: form.description.trim(),
        startDate: form.startDate || null,
        endDate: form.endDate || null,
        ...(form.ownerId !== project.ownerId ? { ownerId: form.ownerId } : {}),
        archived: form.archived,
        private: form.private,
      }), "บันทึกข้อมูลโครงการแล้ว");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="border-t pt-4 space-y-3" onSubmit={save} aria-labelledby="project-details-heading">
      <h3 id="project-details-heading" className="text-sm font-semibold">ข้อมูลโครงการ</h3>
      <div className="space-y-1.5">
        <Label htmlFor="pd-name">ชื่อโครงการ *</Label>
        <Input id="pd-name" value={form.name} maxLength={255} onChange={(e) => set("name", e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="pd-desc">รายละเอียด</Label>
        <Textarea id="pd-desc" rows={2} value={form.description} onChange={(e) => set("description", e.target.value)} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="pd-start">วันเริ่มโครงการ</Label>
          <Input id="pd-start" type="date" value={form.startDate} onChange={(e) => set("startDate", e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pd-end">วันสิ้นสุด</Label>
          <Input id="pd-end" type="date" value={form.endDate} min={form.startDate || undefined} aria-invalid={datesInvalid} onChange={(e) => set("endDate", e.target.value)} />
        </div>
      </div>
      {datesInvalid && <p className="text-sm text-destructive">วันสิ้นสุดต้องไม่ก่อนวันเริ่มโครงการ</p>}
      <div className="space-y-1.5">
        <Label htmlFor="pd-owner">เจ้าของโครงการ</Label>
        <Select value={form.ownerId} onValueChange={(v) => set("ownerId", v)} disabled={!canTransfer}>
          <SelectTrigger id="pd-owner" aria-describedby={canTransfer ? undefined : "pd-owner-hint"}><SelectValue /></SelectTrigger>
          <SelectContent>{owners.map((u) => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}</SelectContent>
        </Select>
        {!canTransfer && <p id="pd-owner-hint" className="text-xs text-muted-foreground">โอนความเป็นเจ้าของได้เฉพาะเจ้าของโครงการหรือ Super Admin</p>}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <Switch checked={form.archived} onCheckedChange={(v) => set("archived", v)} aria-label="เก็บโครงการถาวร" />
        เก็บถาวร (ซ่อนจากการสร้างงานใหม่)
      </label>
      <label className="flex items-center gap-2 text-sm">
        <Switch checked={form.private} onCheckedChange={(v) => set("private", v)} aria-label="โครงการส่วนตัว" />
        ส่วนตัว (เห็นเฉพาะสมาชิกโครงการและ Super Admin)
      </label>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" disabled={!changed || saving} onClick={() => setForm(initial())}>คืนค่า</Button>
        <Button type="submit" size="sm" disabled={!changed || !form.name.trim() || datesInvalid || saving}>{saving ? "กำลังบันทึก…" : "บันทึกข้อมูลโครงการ"}</Button>
      </div>
    </form>
  );
}
