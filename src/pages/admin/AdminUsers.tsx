import { useEffect, useMemo, useState } from "react";
import { KeyRound, Pencil, Search, Trash2, UserPlus } from "lucide-react";
import { AdminPage } from "@/components/parktalk/AdminPage";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { ReasonDialog } from "@/components/parktalk/ReasonDialog";
import { UserAvatar } from "@/components/parktalk/UserAvatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ROLES, ROLE_LABEL } from "@/lib/parktalk/constants";
import { run } from "@/lib/parktalk/run";
import { accountRoleChangeImpact, deactivateBlocker, userDeleteBlocker } from "@/lib/parktalk/permissions";
import { createUser, deleteUser, resetPassword, setUserActive, updateUser, useCurrentUser, useDb } from "@/lib/parktalk/store";
import { fmtDate } from "@/lib/parktalk/time";
import type { Role, User } from "@/lib/parktalk/types";

export default function AdminUsers() {
  const db = useDb();
  const me = useCurrentUser();
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [resetFor, setResetFor] = useState<string | null>(null);
  const [editFor, setEditFor] = useState<string | null>(null);
  const [deleteFor, setDeleteFor] = useState<string | null>(null);
  const [roleChange, setRoleChange] = useState<{ user: User; role: Role } | null>(null);
  const roleImpact = roleChange ? accountRoleChangeImpact(db, roleChange.user.id, roleChange.role) : null;
  // A role change that touches project roles (or cannot happen) is confirmed first; anything else applies at once.
  const changeRole = (user: User, role: Role) => {
    const impact = accountRoleChangeImpact(db, user.id, role);
    if (impact.blockers.length || impact.demoted.length || impact.leaves.length) setRoleChange({ user, role });
    else void run(() => updateUser(user.id, { role }), `เปลี่ยน Role ของ ${user.name} แล้ว`);
  };
  const editUser = db.users.find((user) => user.id === editFor);
  const deleteTarget = db.users.find((user) => user.id === deleteFor);
  const pendingUsers = useMemo(() => {
    const registered = new Set<string>();
    const activated = new Set<string>();
    for (const log of db.auditLogs) {
      if (log.entity !== "user") continue;
      if (log.action === "register") registered.add(log.entityId);
      if (log.action === "activate") activated.add(log.entityId);
    }
    return new Set([...registered].filter((id) => !activated.has(id)));
  }, [db.auditLogs]);

  const users = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.users.filter((u) => !q || `${u.name} ${u.email} ${u.department}`.toLowerCase().includes(q));
  }, [db.users, search]);

  return (
    <AdminPage
      title="บัญชีผู้ใช้"
      subtitle="จัดการบทบาทและสถานะบัญชี รวมถึงคำขอสมัครเดิมที่รออนุมัติ"
      actions={
        <>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ค้นหาชื่อ อีเมล แผนก..." className="pl-9 h-9 bg-card w-60" />
          </div>
          <Button size="sm" onClick={() => setCreateOpen(true)}><UserPlus className="h-4 w-4" /> สร้างบัญชี</Button>
        </>
      }
    >
      <Card className="shadow-card overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>พนักงาน</TableHead>
              <TableHead>แผนก</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>โครงการ</TableHead>
              <TableHead>สร้างเมื่อ</TableHead>
              <TableHead>สถานะ</TableHead>
              <TableHead className="text-right">จัดการบัญชี</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((u) => {
              const self = u.id === me?.id;
              const deleteBlocked = self ? "ไม่สามารถลบบัญชีของตนเองได้" : userDeleteBlocker(db, u.id);
              const closeBlocked = u.active && !self ? deactivateBlocker(db, u.id) : null;
              return (
                <TableRow key={u.id} className={u.active ? "" : "opacity-60"}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <UserAvatar user={u} />
                      <div className="min-w-0">
                        <div className="font-medium">{u.name}{self && <span className="text-xs text-muted-foreground"> (คุณ)</span>}</div>
                        <div className="text-xs text-muted-foreground">{u.email}</div>
                        {!u.active && pendingUsers.has(u.id) && <div className="text-xs font-medium text-foreground">รออนุมัติ</div>}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>{u.department || "—"}</TableCell>
                  <TableCell>
                    <Select value={u.role} disabled={self} onValueChange={(v) => changeRole(u, v as Role)}>
                      <SelectTrigger className="h-8 w-40 text-xs" title={self ? "ไม่สามารถปรับ Role ของตนเองได้" : undefined}><SelectValue /></SelectTrigger>
                      <SelectContent>{ROLES.map((r) => <SelectItem key={r} value={r}>{ROLE_LABEL[r]}</SelectItem>)}</SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell className="text-sm">{db.projects.filter((p) => p.members.some((m) => m.userId === u.id)).length}</TableCell>
                  <TableCell className="text-sm">{fmtDate(u.createdAt)}</TableCell>
                  <TableCell>
                    <label className="flex items-center gap-2 text-sm" title={closeBlocked ? `ปิดบัญชีไม่ได้: ${closeBlocked}` : undefined}>
                      <Switch checked={u.active} disabled={self || !!closeBlocked} onCheckedChange={(v) => run(() => setUserActive(u.id, v), v ? "เปิดบัญชีแล้ว" : "ปิดบัญชีแล้ว")} aria-label={`สถานะบัญชี ${u.name}`} />
                      {u.active ? "ใช้งาน" : "ปิดแล้ว"}
                    </label>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="ghost" onClick={() => setEditFor(u.id)} aria-label={`แก้ไขข้อมูล ${u.name}`}><Pencil className="h-4 w-4" /> แก้ไข</Button>
                    <Button size="sm" variant="ghost" onClick={() => setResetFor(u.id)}><KeyRound className="h-4 w-4" /> ตั้งใหม่</Button>
                    <span className="inline-block" title={deleteBlocked ? `ลบไม่ได้: ${deleteBlocked} — ใช้สวิตช์ปิดบัญชีแทน` : undefined}>
                      <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" disabled={!!deleteBlocked} onClick={() => setDeleteFor(u.id)} aria-label={`ลบบัญชี ${u.name}`}><Trash2 className="h-4 w-4" /> ลบ</Button>
                    </span>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
      <CreateUserDialog open={createOpen} onOpenChange={setCreateOpen} />
      {editUser && <EditUserDialog key={editUser.id} user={editUser} onClose={() => setEditFor(null)} />}
      {roleChange && roleImpact && (
        <AlertDialog open onOpenChange={(open) => !open && setRoleChange(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>เปลี่ยน Role ของ {roleChange.user.name} เป็น {ROLE_LABEL[roleChange.role]}?</AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="space-y-2 text-sm text-muted-foreground">
                  {roleImpact.blockers.length > 0 ? (
                    <>
                      <p>ยังเปลี่ยนไม่ได้ ต้องแก้เรื่องต่อไปนี้ก่อน:</p>
                      <ul className="list-disc pl-5">{roleImpact.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
                    </>
                  ) : roleImpact.leaves.length > 0 ? (
                    <p>Super Admin เข้าถึงทุกโครงการอยู่แล้ว จึงจะถูกนำออกจากรายชื่อสมาชิก {roleImpact.leaves.length} โครงการ: {roleImpact.leaves.map((p) => p.name).join(", ")}</p>
                  ) : (
                    <p>Role ใหม่เป็นผู้ดูแลโครงการไม่ได้ จึงจะเปลี่ยนเป็นหัวหน้าทีมใน {roleImpact.demoted.length} โครงการ: {roleImpact.demoted.map((p) => p.name).join(", ")} — ผู้ดูแลของโครงการเหล่านั้นจะได้รับแจ้ง</p>
                  )}
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
              {roleImpact.blockers.length === 0 && (
                <Button onClick={async () => {
                  if (await run(() => updateUser(roleChange.user.id, { role: roleChange.role }), `เปลี่ยน Role ของ ${roleChange.user.name} แล้ว`)) setRoleChange(null);
                }}>ยืนยันเปลี่ยน Role</Button>
              )}
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
      {deleteTarget && (
        <AlertDialog open onOpenChange={(open) => !open && setDeleteFor(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>ลบบัญชี {deleteTarget.name}?</AlertDialogTitle>
              <AlertDialogDescription>
                บัญชี {deleteTarget.email} จะถูกลบถาวรและกู้คืนไม่ได้ Audit Log จะบันทึกว่าคุณเป็นผู้ลบ พร้อมชื่อและอีเมลของบัญชีนี้
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
              <Button variant="destructive" onClick={async () => {
                if (await run(() => deleteUser(deleteTarget.id), `ลบบัญชี ${deleteTarget.email} แล้ว`)) setDeleteFor(null);
              }}>ยืนยันลบบัญชี</Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
      <ReasonDialog
        open={!!resetFor}
        onOpenChange={(o) => !o && setResetFor(null)}
        title={`ตั้งรหัสผ่านใหม่ · ${db.users.find((u) => u.id === resetFor)?.name ?? ""}`}
        label="รหัสผ่านใหม่ (อย่างน้อย 8 ตัวอักษร)"
        confirmLabel="บันทึกรหัสผ่าน"
        secret
        minLength={8}
        onConfirm={(pw) => run(() => resetFor && resetPassword(resetFor, pw), "ตั้งรหัสผ่านใหม่แล้ว")}
      />
    </AdminPage>
  );
}

function EditUserDialog({ user, onClose }: { user: User; onClose: () => void }) {
  const [name, setName] = useState(user.name);
  const [department, setDepartment] = useState(user.department);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (await run(() => updateUser(user.id, { name, department }), "บันทึกข้อมูลผู้ใช้แล้ว")) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>แก้ไขข้อมูลผู้ใช้</DialogTitle>
          <DialogDescription>{user.email}</DialogDescription>
        </DialogHeader>
        <form id="edit-user-form" className="space-y-4" onSubmit={submit}>
          <div className="space-y-2">
            <Label htmlFor="edit-user-name">ชื่อ-นามสกุล</Label>
            <Input id="edit-user-name" value={name} onChange={(event) => setName(event.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit-user-department">แผนก</Label>
            <Input id="edit-user-department" value={department} onChange={(event) => setDepartment(event.target.value)} />
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>ยกเลิก</Button>
          <Button type="submit" form="edit-user-form" disabled={!name.trim()}>บันทึก</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CreateUserDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const db = useDb();
  const [form, setForm] = useState({ name: "", email: "", role: "developer" as Role, department: "", password: "" });
  useEffect(() => {
    if (open) setForm({ name: "", email: "", role: "developer", department: "", password: "" });
  }, [open]);
  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await run(() => createUser(form), `สร้างบัญชี ${form.email} แล้ว`)) onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>สร้างบัญชีพนักงาน</DialogTitle>
          <DialogDescription>ต้องใช้อีเมลบริษัท @{db.settings.emailDomain} — ระบบจะส่งอีเมลแจ้งผู้ใช้</DialogDescription>
        </DialogHeader>
        <form id="user-form" onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="u-name">ชื่อ-นามสกุล *</Label>
            <Input id="u-name" value={form.name} onChange={(e) => set("name", e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="u-email">อีเมลบริษัท *</Label>
            <Input id="u-email" type="email" value={form.email} onChange={(e) => set("email", e.target.value)} placeholder={`name@${db.settings.emailDomain}`} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label>Role *</Label>
              <Select value={form.role} onValueChange={(v) => set("role", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{ROLES.map((r) => <SelectItem key={r} value={r}>{ROLE_LABEL[r]}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="u-dept">แผนก</Label>
              <Input id="u-dept" value={form.department} onChange={(e) => set("department", e.target.value)} />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="u-pw">รหัสผ่านเริ่มต้น * (อย่างน้อย 8 ตัวอักษร)</Label>
            <Input id="u-pw" type="password" autoComplete="new-password" value={form.password} onChange={(e) => set("password", e.target.value)} />
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>ยกเลิก</Button>
          <Button type="submit" form="user-form" disabled={!form.name.trim() || !form.email.trim() || form.password.length < 8}>สร้างบัญชี</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
