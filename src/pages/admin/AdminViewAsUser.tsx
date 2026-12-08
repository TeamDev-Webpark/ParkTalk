import { useState } from "react";
import { AdminPage } from "@/components/parktalk/AdminPage";
import { EmptyState } from "@/components/parktalk/EmptyState";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ACTION_LABEL, PROJECT_ACTION_LABEL, PROJECT_ACTIONS, ROLE_LABEL } from "@/lib/parktalk/constants";
import { BOARD_ACTIONS, can, canInProject, projectAccess } from "@/lib/parktalk/permissions";
import { useDb } from "@/lib/parktalk/store";
import type { Project, User } from "@/lib/parktalk/types";

const allowed = (value: boolean) => (value ? "อนุญาต" : "ไม่อนุญาต");

/** What one account sees and may do, project by project — read from the same rules the app enforces. */
export default function AdminViewAsUser() {
  const db = useDb();
  const [userId, setUserId] = useState("");
  const user = db.users.find((u) => u.id === userId);
  const projects = user
    ? db.projects
      .map((project) => ({ project, access: projectAccess(db, user, project) }))
      .sort((a, b) => Number(b.access.visible) - Number(a.access.visible))
    : [];

  return (
    <AdminPage
      title="ดูสิทธิ์ในมุมผู้ใช้"
      subtitle="เลือกบัญชีเพื่อดูว่าเห็นโครงการใด เพราะอะไร และทำอะไรได้บ้างในแต่ละบอร์ด — อ่านอย่างเดียว ไม่เปลี่ยนสิทธิ์"
    >
      <div className="grid grid-cols-2 md:grid-cols-12 gap-2">
        <div className="col-span-2 md:col-span-4">
          <Select value={userId} onValueChange={setUserId}>
            <SelectTrigger className="h-10 bg-card" aria-label="บัญชีที่ต้องการดู"><SelectValue placeholder="เลือกบัญชี" /></SelectTrigger>
            <SelectContent>
              {db.users.map((u) => <SelectItem key={u.id} value={u.id}>{u.name} · {ROLE_LABEL[u.role]}{u.active ? "" : " (ปิดบัญชี)"}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>
      {!user ? (
        <EmptyState>เลือกบัญชีเพื่อดูสิทธิ์ในแต่ละโครงการ</EmptyState>
      ) : projects.length === 0 ? (
        <EmptyState>ยังไม่มีโครงการ</EmptyState>
      ) : (
        projects.map(({ project, access }) => (
          <section key={project.id} className="space-y-3" aria-labelledby={`va-${project.id}`}>
            <div>
              <h2 id={`va-${project.id}`} className="text-lg font-semibold">{project.name}</h2>
              <p className="text-sm text-muted-foreground">{access.visible ? "มองเห็น" : "มองไม่เห็น"} — {access.reason}</p>
            </div>
            {access.visible && <ProjectGrants user={user} project={project} />}
          </section>
        ))
      )}
      <ul className="text-xs text-muted-foreground space-y-1 list-disc pl-5">
        <li>สิทธิ์ในโครงการมาจากบทบาทในโครงการ — ตั้งที่หน้าโครงการ</li>
        <li>สิทธิ์การ์ดมาจาก Role ของบัญชี ตามที่ตั้งไว้ในแต่ละบอร์ด — ผู้ชมและผู้ที่ไม่ได้เป็นสมาชิกทำไม่ได้ทุกช่อง</li>
        <li>หน้านี้คำนวณจากกฎเดียวกับที่ระบบใช้ตรวจจริง</li>
      </ul>
    </AdminPage>
  );
}

function ProjectGrants({ user, project }: { user: User; project: Project }) {
  const db = useDb();
  const span = Math.max(project.boards.length, 1);
  // A project with no board yet still shows what it allows as a whole.
  const columns = project.boards.length ? project.boards : [{ id: "", name: "ทั้งโครงการ" }];
  return (
    <Card className="shadow-card overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="min-w-64">การดำเนินการ</TableHead>
            {columns.map((board) => <TableHead key={board.id} className="text-center min-w-28">{board.name}</TableHead>)}
          </TableRow>
        </TableHeader>
        <TableBody>
          {PROJECT_ACTIONS.map((action) => {
            const value = canInProject(user, project, action);
            return (
              <TableRow key={action}>
                <TableCell>
                  <div className="font-medium">{PROJECT_ACTION_LABEL[action]}</div>
                  <div className="text-xs text-muted-foreground">ทั้งโครงการ</div>
                </TableCell>
                <TableCell colSpan={span} className="text-center">
                  <Checkbox checked={value} disabled aria-label={`${project.name} · ${PROJECT_ACTION_LABEL[action]}: ${allowed(value)}`} />
                </TableCell>
              </TableRow>
            );
          })}
          {project.boards.length > 0 && BOARD_ACTIONS.map((action) => (
            <TableRow key={action}>
              <TableCell>
                <div className="font-medium">{ACTION_LABEL[action]}</div>
                <div className="text-xs text-muted-foreground">แยกตามบอร์ด</div>
              </TableCell>
              {project.boards.map((board) => {
                const value = can(db, user, action, project, board.id);
                return (
                  <TableCell key={board.id} className="text-center">
                    <Checkbox checked={value} disabled aria-label={`${board.name} · ${ACTION_LABEL[action]}: ${allowed(value)}`} />
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}
