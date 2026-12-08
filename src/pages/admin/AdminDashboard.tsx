import { ArrowUpRight, BellRing, ClipboardList, FolderKanban, History, Settings, ShieldCheck, UserSearch, UsersRound } from "lucide-react";
import { Link } from "react-router-dom";
import { AdminPage } from "@/components/parktalk/AdminPage";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useBackendStatus } from "@/hooks/use-backend";
import { ROLE_LABEL, ROLES } from "@/lib/parktalk/constants";
import { useDb } from "@/lib/parktalk/store";
import { fmtDateTime, timeStatus } from "@/lib/parktalk/time";

const managementLinks = [
  { to: "/admin/users", label: "จัดการผู้ใช้", description: "สร้างบัญชี เปลี่ยนบทบาท และจัดการสถานะ", icon: UsersRound },
  { to: "/admin/permissions", label: "สิทธิ์ระดับระบบ", description: "กำหนดสิทธิ์สร้างโครงการและจัดการสมาชิก", icon: ShieldCheck },
  { to: "/admin/view-as", label: "ดูสิทธิ์ในมุมผู้ใช้", description: "ตรวจว่าแต่ละบัญชีเห็นโครงการใดและทำอะไรได้", icon: UserSearch },
  { to: "/admin/settings", label: "ตั้งค่าระบบ", description: "ข้อมูลบริษัท การแจ้งเตือน และเวลาทำการ", icon: Settings },
  { to: "/admin/audit-logs", label: "ประวัติระบบ", description: "ค้นหาและส่งออกบันทึกการเปลี่ยนแปลง", icon: History },
];

export default function AdminDashboard() {
  const isBackendOnline = useBackendStatus();
  const { users, projects, tasks, emails, auditLogs, settings } = useDb();
  const activeUsers = users.filter((user) => user.active);
  const activeProjects = projects.filter((project) => !project.archived);
  const overdue = tasks.filter((task) => timeStatus(task, settings) === "overdue").length;
  const pendingEmail = emails.filter((email) => email.status === "queued").length;
  const metrics = [
    { label: "ผู้ใช้ทั้งหมด", value: users.length, detail: `ใช้งาน ${activeUsers.length} · ปิด ${users.length - activeUsers.length}`, icon: UsersRound },
    { label: "โครงการที่เปิดอยู่", value: activeProjects.length, detail: `บอร์ดในโครงการที่เปิด ${activeProjects.reduce((total, project) => total + project.boards.length, 0)}`, icon: FolderKanban },
    { label: "การ์ดทั้งหมด", value: tasks.length, detail: `รอตรวจ ${tasks.filter((task) => task.status === "review").length} · เลยกำหนด ${overdue}`, icon: ClipboardList },
    { label: "อีเมลในคิว", value: pendingEmail, detail: settings.emailEnabled ? "เปิดการแจ้งเตือนอีเมล" : "ปิดการแจ้งเตือนอีเมล", icon: BellRing },
  ];

  return (
    <AdminPage title="แดชบอร์ดผู้ดูแล" subtitle={settings.companyName}>
      <p role="status" className="rounded-lg border bg-card px-4 py-3 text-sm">
        <span className="font-medium">สถานะ PostgreSQL</span>
        <span className="ml-3 text-muted-foreground">
          {isBackendOnline === null ? "กำลังตรวจสอบ" : isBackendOnline ? "เชื่อมต่อแล้ว" : "เชื่อมต่อ API หรือฐานข้อมูลไม่ได้"}
        </span>
      </p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map(({ label, value, detail, icon: Icon }) => (
          <Card key={label} className="p-4 shadow-card">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Icon className="h-4 w-4 text-primary" aria-hidden="true" />
              {label}
            </div>
            <p className="my-2 text-3xl font-semibold tabular-nums">{value.toLocaleString("th-TH")}</p>
            <p className="text-sm text-muted-foreground">{detail}</p>
          </Card>
        ))}
      </div>

      <section className="space-y-3" aria-labelledby="admin-management">
        <h2 id="admin-management" className="text-lg font-semibold">จัดการระบบ</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {managementLinks.map(({ to, label, description, icon: Icon }) => (
            <Link key={to} to={to} className="group flex items-start gap-3 rounded-lg border bg-card p-4 shadow-card transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Icon className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
              <div className="flex-1 space-y-1">
                <p className="font-semibold">{label}</p>
                <p className="text-sm text-muted-foreground">{description}</p>
              </div>
              <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground group-hover:text-primary" aria-hidden="true" />
            </Link>
          ))}
        </div>
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Card className="p-4 shadow-card">
          <h2 className="text-lg font-semibold">ผู้ใช้แยกตามบทบาท</h2>
          <dl className="mt-2 divide-y">
            {ROLES.map((role) => {
              const total = users.filter((user) => user.role === role).length;
              const active = activeUsers.filter((user) => user.role === role).length;
              return (
                <div key={role} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <dt>{ROLE_LABEL[role]}</dt>
                  <dd className="shrink-0 tabular-nums text-muted-foreground">{active} ใช้งาน / {total} ทั้งหมด</dd>
                </div>
              );
            })}
          </dl>
        </Card>

        <Card className="p-4 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">กิจกรรมระบบล่าสุด</h2>
            <Button asChild variant="outline" size="sm"><Link to="/admin/audit-logs">ดูประวัติทั้งหมด</Link></Button>
          </div>
          {auditLogs.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">ยังไม่มีประวัติกิจกรรม</p>
          ) : (
            <ul className="mt-2 divide-y">
              {auditLogs.slice(0, 5).map((log) => (
                <li key={log.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2.5">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-medium">{log.detail}</p>
                    <p className="text-xs text-muted-foreground">{log.userId ? users.find((user) => user.id === log.userId)?.name ?? log.userId : "ระบบ"}</p>
                  </div>
                  <time dateTime={log.createdAt} className="text-xs text-muted-foreground">{fmtDateTime(log.createdAt)}</time>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </AdminPage>
  );
}
