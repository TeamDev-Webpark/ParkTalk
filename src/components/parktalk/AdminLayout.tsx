import { useState } from "react";
import { ClipboardList, KanbanSquare, LayoutDashboard, LogOut, Menu, Settings, ShieldCheck, UserSearch, UsersRound } from "lucide-react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { logout, useCurrentUser } from "@/lib/parktalk/store";
import { cn } from "@/lib/utils";
import { ParkTalkLogo } from "./ParkTalkLogo";
import { UserAvatar } from "./UserAvatar";
import { ThemeToggle } from "./ThemeToggle";

const links = [
  { to: "/admin", label: "แดชบอร์ดผู้ดูแล", icon: LayoutDashboard },
  { to: "/admin/users", label: "บัญชีผู้ใช้", icon: UsersRound },
  { to: "/admin/permissions", label: "สิทธิ์ระดับระบบ", icon: ShieldCheck },
  { to: "/admin/view-as", label: "ดูสิทธิ์ในมุมผู้ใช้", icon: UserSearch },
  { to: "/admin/settings", label: "ตั้งค่าระบบ", icon: Settings },
  { to: "/admin/audit-logs", label: "ประวัติระบบ", icon: ClipboardList },
];

export default function AdminLayout() {
  const user = useCurrentUser();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  if (!user) return null;

  const signOut = () => {
    logout();
    navigate("/login", { replace: true });
  };

  const boardLink = (
    <div className="border-b px-3 py-4">
      <Button asChild size="sm" variant="outline" className="w-full justify-start">
        <Link to="/projects"><KanbanSquare className="h-4 w-4" aria-hidden="true" /> ไปหน้าบอร์ด</Link>
      </Button>
    </div>
  );

  const navigation = (
    <nav aria-label="เมนูผู้ดูแลระบบ" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
      {links.map(({ to, label, icon: Icon }) => (
        <NavLink key={to} to={to} end onClick={() => setMenuOpen(false)}
          className={({ isActive }) => cn(
            "flex items-center gap-3 rounded-md border border-transparent px-3 py-2.5 text-sm font-medium transition-colors",
            isActive ? "border-primary/25 bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
          {label}
        </NavLink>
      ))}
    </nav>
  );

  const account = (
    <div className="space-y-3 border-t p-4">
      <div className="flex items-center gap-2.5">
        <UserAvatar user={user} />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{user.name}</p>
          <p className="text-xs text-muted-foreground">Super Admin</p>
        </div>
      </div>
      <Button variant="ghost" className="w-full justify-start text-muted-foreground" onClick={signOut}>
        <LogOut className="h-4 w-4" /> ออกจากระบบ
      </Button>
    </div>
  );

  return (
    <div className="min-h-screen bg-background lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-dvh flex-col border-r bg-card lg:flex">
        <div className="flex items-center justify-between gap-2 border-b px-4 py-5">
          <Link to="/admin" className="flex items-center gap-3" aria-label="ParkTalk ผู้ดูแลระบบ">
            <ParkTalkLogo />
            <div>
              <p className="font-semibold">ParkTalk</p>
              <p className="text-xs text-muted-foreground">ผู้ดูแลระบบ</p>
            </div>
          </Link>
          <ThemeToggle />
        </div>
        {boardLink}
        {navigation}
        {account}
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b bg-card px-3 py-2 lg:hidden">
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="เปิดเมนูผู้ดูแลระบบ"><Menu className="h-5 w-5" /></Button>
            </SheetTrigger>
            <SheetContent side="left" className="flex w-72 flex-col gap-0 p-0">
              <SheetHeader className="border-b px-5 py-4 text-left">
                <SheetTitle>ParkTalk</SheetTitle>
                <SheetDescription>ผู้ดูแลระบบ</SheetDescription>
              </SheetHeader>
              {boardLink}
              {navigation}
              {account}
            </SheetContent>
          </Sheet>
          <Link to="/admin" className="flex items-center gap-2 text-sm font-semibold">
            <ParkTalkLogo className="h-6 w-6" /> ParkTalk ผู้ดูแลระบบ
          </Link>
          <ThemeToggle className="ml-auto" />
        </header>
        <main className="mx-auto w-full max-w-screen-2xl px-4 py-5 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
