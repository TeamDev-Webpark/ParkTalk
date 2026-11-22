import { RotateCcw } from "lucide-react";
import { AdminPage } from "@/components/parktalk/AdminPage";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ACTIONS, ACTION_LABEL, CONFIGURABLE_ROLES, DEFAULT_PERMISSIONS, ROLE_LABEL } from "@/lib/parktalk/constants";
import { isBoardAction } from "@/lib/parktalk/permissions";
import { run } from "@/lib/parktalk/run";
import { setPermission, useDb } from "@/lib/parktalk/store";

const SYSTEM_ACTIONS = ACTIONS.filter((action) => action !== "manageUsers" && !isBoardAction(action));

export default function AdminPermissions() {
  const db = useDb();
  const perms = db.settings.permissions;

  const resetDefaults = () =>
    run(async () => {
      for (const role of CONFIGURABLE_ROLES) {
        for (const action of SYSTEM_ACTIONS) {
          if (perms[role][action] !== DEFAULT_PERMISSIONS[role][action]) {
            await setPermission(role, action, DEFAULT_PERMISSIONS[role][action]);
          }
        }
      }
    }, "คืนค่าสิทธิ์เริ่มต้นแล้ว");

  return (
    <AdminPage
      title="สิทธิ์ระดับระบบ"
      subtitle="ตั้งค่าสิทธิ์จัดการบัญชีและโครงการ ส่วนสิทธิ์เกี่ยวกับการ์ดตั้งค่าได้จากเมนูของแต่ละบอร์ด"
      actions={<Button size="sm" variant="outline" onClick={resetDefaults}><RotateCcw className="h-4 w-4" /> คืนค่าเริ่มต้น</Button>}
    >
      <Card className="shadow-card overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-48">การดำเนินการ</TableHead>
              {CONFIGURABLE_ROLES.map((r) => <TableHead key={r} className="text-center min-w-32">{ROLE_LABEL[r]}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {SYSTEM_ACTIONS.map((a) => (
              <TableRow key={a}>
                <TableCell className="font-medium">{ACTION_LABEL[a]}</TableCell>
                {CONFIGURABLE_ROLES.map((r) => {
                  const scoped = perms[r][a] && a !== "createProject" && a !== "viewAllProjects";
                  return (
                    <TableCell key={r} className="text-center">
                      <span className="inline-flex items-center gap-1">
                        <Checkbox
                          checked={perms[r][a]}
                          onCheckedChange={(v) => run(() => setPermission(r, a, v === true))}
                          aria-label={`${ROLE_LABEL[r]} · ${ACTION_LABEL[a]}`}
                        />
                        {scoped && <span className="text-xs text-muted-foreground">*</span>}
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
        <li>* ใช้ได้เฉพาะในโครงการที่เป็นสมาชิก — บทบาทในโครงการ (Manager / Leader) กำหนดที่หน้าโครงการ</li>
        <li>สิทธิ์จัดการบัญชีและตั้งค่าระบบเป็นของ Super Admin</li>
        <li>ทุกการเปลี่ยนแปลงสิทธิ์ถูกบันทึกใน Audit Log</li>
      </ul>
    </AdminPage>
  );
}
