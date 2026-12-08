import { useEffect, useMemo, useState } from "react";
import { Lock, RotateCcw } from "lucide-react";
import { AdminPage } from "@/components/parktalk/AdminPage";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ACTION_LABEL, CONFIGURABLE_ROLES, DEFAULT_PERMISSIONS, ROLE_LABEL, SYSTEM_ACTIONS, SYSTEM_ACTION_HINT } from "@/lib/parktalk/constants";
import { lockedSystemPermission, permissionsVersion, systemPermission } from "@/lib/parktalk/permissions";
import { run } from "@/lib/parktalk/run";
import { setPermissions, useDb } from "@/lib/parktalk/store";
import type { Role, Settings, SystemAction } from "@/lib/parktalk/types";

type Matrix = Record<Role, Record<SystemAction, boolean>>;
type Change = { role: Role; action: SystemAction; value: boolean };

const allowed = (value: boolean) => (value ? "อนุญาต" : "ไม่อนุญาต");

function snapshot(permissions: Settings["permissions"]) {
  const values = Object.fromEntries(CONFIGURABLE_ROLES.map((role) =>
    [role, Object.fromEntries(SYSTEM_ACTIONS.map((action) => [action, systemPermission(permissions, role, action)]))],
  )) as Matrix;
  return { values, version: permissionsVersion(permissions) };
}

export default function AdminPermissions() {
  const db = useDb();
  const perms = db.settings.permissions;
  // The matrix as it was when editing began: changes are measured against it, and its
  // version goes with the save so a newer save by someone else is not overwritten.
  const [start, setStart] = useState(() => snapshot(perms));
  const [draft, setDraft] = useState(start.values);
  const [reviewing, setReviewing] = useState(false);

  const changes = useMemo<Change[]>(() => CONFIGURABLE_ROLES.flatMap((role) =>
    SYSTEM_ACTIONS.filter((action) => draft[role][action] !== start.values[role][action])
      .map((action) => ({ role, action, value: draft[role][action] })),
  ), [draft, start]);
  const dirty = changes.length > 0;

  // Follow saves from elsewhere while nothing is being edited.
  useEffect(() => {
    if (dirty) return;
    const latest = snapshot(perms);
    setStart(latest);
    setDraft(latest.values);
  }, [perms]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (role: Role, action: SystemAction, value: boolean) =>
    setDraft((d) => ({ ...d, [role]: { ...d[role], [action]: value } }));

  const discard = () => {
    const latest = snapshot(perms);
    setStart(latest);
    setDraft(latest.values);
  };

  /** Puts the defaults in the draft; nothing is saved until it is reviewed. */
  const resetDefaults = () => setDraft((d) => Object.fromEntries(CONFIGURABLE_ROLES.map((role) =>
    [role, Object.fromEntries(SYSTEM_ACTIONS.map((action) =>
      [action, lockedSystemPermission(role, action)?.value ?? DEFAULT_PERMISSIONS[role][action] ?? d[role][action]]))],
  )) as Matrix);

  const save = async () => {
    const saved = await run(() => setPermissions(changes, start.version), `บันทึกสิทธิ์ ${changes.length} รายการแล้ว`);
    setReviewing(false);
    // Saved: the draft is now the matrix. Refused (someone saved first): the draft stays, and ยกเลิก loads theirs.
    if (saved) setStart({ values: draft, version: permissionsVersion(draft as Settings["permissions"]) });
  };

  const usersWith = (role: Role) => db.users.filter((u) => u.active && u.role === role).length;

  return (
    <AdminPage
      title="สิทธิ์ระดับระบบ"
      subtitle="สิทธิ์ของบัญชีที่ไม่ขึ้นกับโครงการ — สิ่งที่ทำได้ในโครงการตั้งตามบทบาทในโครงการที่หน้าโครงการ และสิทธิ์การ์ดตั้งที่เมนูของแต่ละบอร์ด"
      actions={
        <>
          {/* The count rides in the button, so the header does not reflow while editing. */}
          <span className="sr-only" role="status">{dirty ? `ยังไม่บันทึก ${changes.length} รายการ` : ""}</span>
          <Button size="sm" variant="outline" onClick={resetDefaults}><RotateCcw className="h-4 w-4" /> ใช้ค่าเริ่มต้น</Button>
          <Button size="sm" variant="outline" disabled={!dirty} onClick={discard}>ยกเลิก</Button>
          <Button size="sm" disabled={!dirty} onClick={() => setReviewing(true)}>{dirty ? `บันทึก (${changes.length})` : "บันทึก"}</Button>
        </>
      }
    >
      <Card className="shadow-card overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-64">การดำเนินการ</TableHead>
              <TableHead className="text-center min-w-28">{ROLE_LABEL.super_admin}</TableHead>
              {CONFIGURABLE_ROLES.map((r) => <TableHead key={r} className="text-center min-w-32">{ROLE_LABEL[r]}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {SYSTEM_ACTIONS.map((a) => (
              <TableRow key={a}>
                <TableCell>
                  <div className="font-medium">{ACTION_LABEL[a]}</div>
                  <div className="text-xs text-muted-foreground">{SYSTEM_ACTION_HINT[a]}</div>
                </TableCell>
                <TableCell className="text-center">
                  <span className="inline-flex items-center gap-1" title="Super Admin มีทุกสิทธิ์เสมอ">
                    <Checkbox className="rounded-[4px]" checked disabled aria-label={`${ROLE_LABEL.super_admin} · ${ACTION_LABEL[a]} (ล็อก)`} />
                    <Lock className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
                  </span>
                </TableCell>
                {CONFIGURABLE_ROLES.map((r) => {
                  const locked = lockedSystemPermission(r, a);
                  const value = draft[r][a];
                  const changed = value !== start.values[r][a];
                  const offDefault = !locked && value !== DEFAULT_PERMISSIONS[r][a];
                  return (
                    <TableCell key={r} className={changed ? "text-center bg-primary/10" : "text-center"}>
                      <span className="inline-flex items-center gap-1" title={locked ? `ล็อก: ${locked.reason}` : offDefault ? "ต่างจากค่าเริ่มต้น" : undefined}>
                        <Checkbox
                          className="rounded-[4px]"
                          checked={value}
                          disabled={!!locked}
                          onCheckedChange={(v) => set(r, a, v === true)}
                          aria-label={`${ROLE_LABEL[r]} · ${ACTION_LABEL[a]}${locked ? " (ล็อก)" : ""}`}
                        />
                        {locked && <Lock className="h-3 w-3 text-muted-foreground" aria-hidden="true" />}
                        {offDefault && (
                          <span className="h-1.5 w-1.5 rounded-full bg-primary">
                            <span className="sr-only">ต่างจากค่าเริ่มต้น</span>
                          </span>
                        )}
                      </span>
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <ul className="text-xs text-muted-foreground space-y-1 list-disc pl-5">
        <li>การสร้าง Board, เชิญสมาชิก และแต่งตั้งบทบาท ตัดสินจากบทบาทในโครงการ (ผู้ดูแลโครงการ / หัวหน้าทีม / สมาชิก) ไม่ใช่จากหน้านี้</li>
        <li><Lock className="inline h-3 w-3" aria-hidden="true" /> ช่องที่ล็อกเปลี่ยนไม่ได้ — ชี้ที่ช่องเพื่อดูเหตุผล · จุดสีหมายถึงต่างจากค่าเริ่มต้น</li>
        <li>สิทธิ์จัดการบัญชีและตั้งค่าระบบเป็นของ Super Admin · ทุกการเปลี่ยนแปลงถูกบันทึกใน Audit Log พร้อมค่าเดิมและค่าใหม่</li>
      </ul>
      {reviewing && (
        <AlertDialog open onOpenChange={(open) => !open && setReviewing(false)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>บันทึกการเปลี่ยนสิทธิ์ {changes.length} รายการ?</AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="space-y-2 text-sm text-muted-foreground">
                  <p>มีผลทันทีกับทุกคนที่ใช้งานอยู่ รวมถึงคนที่เข้าสู่ระบบค้างไว้</p>
                  <ul className="list-disc pl-5 space-y-1">
                    {changes.map((c) => (
                      <li key={`${c.role}.${c.action}`}>
                        <span className="text-foreground">{ROLE_LABEL[c.role]} · {ACTION_LABEL[c.action]}</span>: {allowed(!c.value)} → {allowed(c.value)}
                        {" "}— ผู้ใช้ {usersWith(c.role)} คนจะ{c.value ? "ได้" : "เสีย"}สิทธิ์นี้
                      </li>
                    ))}
                  </ul>
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
              <Button onClick={save}>ยืนยันบันทึก</Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </AdminPage>
  );
}
