import { useEffect, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  BarChart3,
  Bell,
  CalendarDays,
  ChevronDown,
  History,
  KanbanSquare,
  ListChecks,
  LogOut,
  Menu,
  Search,
  Settings,
  UserRound,
  UsersRound,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { GlobalSearch } from "./GlobalSearch";
import { ParkTalkLogo, WebparkLogo } from "./ParkTalkLogo";
import { UserAvatar } from "./UserAvatar";
import { ThemeToggle } from "./ThemeToggle";
import { useAppTheme } from "@/lib/parktalk/theme";
import { ROLE_LABEL } from "@/lib/parktalk/constants";
import { can } from "@/lib/parktalk/permissions";
import { logout, useCurrentUser, useDb } from "@/lib/parktalk/store";
import { useBackendStatus } from "@/hooks/use-backend";
import { cn } from "@/lib/utils";

/** Same as the <title> in index.html, shown on pages outside the app shell. */
const DEFAULT_TITLE = "ParkTalk by WEBPARK — ระบบวางแผนและมอบหมายงานทีม Dev";

export interface AppLayoutProps {
  children: React.ReactNode;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  contentClassName?: string;
  /** full-width content instead of the centred container */
  wide?: boolean;
  /** page draws its own header and fills the remaining height (board) */
  bare?: boolean;
}

export default function AppLayout({ children, title, subtitle, actions, contentClassName, wide, bare }: AppLayoutProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const db = useDb();
  const user = useCurrentUser();
  const { theme } = useAppTheme();
  const isBackendOnline = useBackendStatus();
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    document.title = `${title} · ParkTalk`;
    // Pages outside the app shell (login, register) keep no stale title after sign-out.
    return () => { document.title = DEFAULT_TITLE; };
  }, [title]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!user) return null;

  const unread = db.notifications.filter((n) => n.userId === user.id && !n.read).length;
  const myOpen = db.tasks.filter((t) => t.assigneeId === user.id && !["done", "documents"].includes(t.status)).length;
  const isAdmin = can(db, user, "manageUsers");
  const canViewWorkload = can(db, user, "assignTask");
  // Super Admin reads the full log in the admin area; others granted it read their projects' history here.
  const canViewHistory = !isAdmin && can(db, user, "viewAuditLog");
  const onBoard = location.pathname.startsWith("/projects") || location.pathname.startsWith("/tasks");

  const nav = [
    { to: "/projects", label: "โครงการ", icon: KanbanSquare, active: onBoard },
    { to: "/my-tasks", label: "งานของฉัน", icon: ListChecks, badge: myOpen },
    { to: "/calendar", label: "ปฏิทินรวม", icon: CalendarDays },
  ];
  const reportEntry = { to: "/dashboard", label: "รายงานรวม", icon: BarChart3 };
  const workloadEntry = { to: "/team/workload", label: "ภาระงานทีม", icon: UsersRound };
  const historyEntry = { to: "/history", label: "ประวัติการเปลี่ยนแปลง", icon: History };
  const reportEntries = [reportEntry, ...(canViewWorkload ? [workloadEntry] : []), ...(canViewHistory ? [historyEntry] : [])];
  const onReports = reportEntries.some((entry) => location.pathname === entry.to);

  const handleLogout = () => {
    logout();
    toast.success("ออกจากระบบเรียบร้อยแล้ว");
    navigate("/login");
  };

  const navLink = (item: (typeof nav)[number], mobile = false) => (
    <NavLink
      key={item.to}
      to={item.to}
      onClick={() => setMenuOpen(false)}
      className={({ isActive }) =>
        cn(
          "flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
          isActive || item.active ? "bg-foreground/10 text-foreground" : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
          mobile && "py-3 text-base",
        )
      }
    >
      <item.icon className="h-4 w-4" />
      {item.label}
      {"badge" in item && item.badge ? (
        <span className="min-w-5 h-5 px-1.5 rounded-full bg-primary text-[11px] font-bold grid place-items-center">{item.badge}</span>
      ) : null}
    </NavLink>
  );

  return (
    <div className="h-screen flex flex-col bg-background overflow-hidden">
      <header className="shrink-0 z-30 h-16 border-b border-border bg-[hsl(var(--nav-surface))] text-foreground">
        <div className="h-full px-3 sm:px-4 flex items-center gap-2 sm:gap-4">
          <Button variant="ghost" size="icon" className="lg:hidden text-foreground hover:bg-foreground/10" onClick={() => setMenuOpen(true)} aria-label="เมนู">
            <Menu className="h-5 w-5" />
          </Button>
          <button onClick={() => navigate("/projects")} className="flex items-center gap-2 shrink-0" aria-label="ParkTalk หน้าแรก">
            <ParkTalkLogo className="sm:hidden" />
            <WebparkLogo onDark={theme === "dark"} className="hidden sm:block h-7" />
            <span className="hidden sm:block h-6 w-px bg-border" aria-hidden />
            <span className="hidden text-base font-bold tracking-tight min-[360px]:inline">ParkTalk</span>
          </button>

          <nav className="hidden lg:flex items-center gap-1 ml-2" aria-label="เมนูหลัก">
            {nav.map((item) => navLink(item))}
            {reportEntries.length > 1 ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className={cn("flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium hover:bg-foreground/10", onReports ? "bg-foreground/10 text-foreground" : "text-muted-foreground")}>
                    <BarChart3 className="h-4 w-4" /> รายงาน <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  {reportEntries.map((entry) => <DropdownMenuItem key={entry.to} asChild><NavLink to={entry.to}>{entry.label}</NavLink></DropdownMenuItem>)}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : navLink(reportEntry)}
          </nav>

          <div className="ml-auto flex min-w-0 items-center gap-1 sm:gap-2">
            <button
              onClick={() => setSearchOpen(true)}
              className="hidden xl:flex w-64 2xl:w-80 items-center gap-2 h-10 rounded-lg border border-border bg-foreground/5 px-3 text-sm text-muted-foreground hover:bg-foreground/10 transition-colors"
            >
              <Search className="h-4 w-4 shrink-0" />
              <span className="truncate">ค้นหาการ์ด งาน หรือ @สมาชิก...</span>
              <kbd className="ml-auto shrink-0 rounded border border-border px-1.5 text-[11px]">Ctrl K</kbd>
            </button>

            <Button variant="ghost" size="icon" className="xl:hidden text-foreground hover:bg-foreground/10" onClick={() => setSearchOpen(true)} aria-label="ค้นหา">
              <Search className="h-5 w-5" />
            </Button>
            <ThemeToggle className="hover:bg-foreground/10" />
            <Button variant="ghost" size="icon" className="relative text-foreground hover:bg-foreground/10" onClick={() => navigate("/notifications")} aria-label={`การแจ้งเตือน ${unread} รายการที่ยังไม่อ่าน`}>
              <Bell className="h-5 w-5" />
              {unread > 0 && (
                <span className="absolute top-1.5 right-1.5 min-w-4 h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold grid place-items-center">
                  {unread > 9 ? "9+" : unread}
                </span>
              )}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-1 rounded-full pl-1 pr-1.5 py-1 hover:bg-foreground/10" aria-label="บัญชีของฉัน">
                  <UserAvatar user={user} />
                  <ChevronDown className="h-3.5 w-3.5 opacity-60 hidden sm:block" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel className="font-normal">
                  <div className="font-semibold">{user.name}</div>
                  <div className="text-xs text-muted-foreground">{ROLE_LABEL[user.role]} · {user.email}</div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => navigate("/profile")}>
                  <UserRound className="h-4 w-4 mr-2" /> ตั้งค่าโปรไฟล์
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => navigate("/notifications")}>การแจ้งเตือน</DropdownMenuItem>
                {isAdmin && (
                  <DropdownMenuItem asChild><NavLink to="/admin"><Settings className="mr-2 h-4 w-4" /> ผู้ดูแลระบบ</NavLink></DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={handleLogout} className="text-destructive focus:text-destructive">
                  <LogOut className="h-4 w-4 mr-2" /> ออกจากระบบ
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>
      {isBackendOnline === false && (
        <p role="status" className="flex shrink-0 items-center justify-center gap-2 border-b border-amber-500/25 bg-amber-500/10 px-3 py-2 text-sm text-amber-300 theme-light:text-amber-800">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          เชื่อมต่อระบบไม่ได้ ข้อมูลอาจยังไม่อัปเดต
        </p>
      )}

      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" className="w-72 bg-[hsl(var(--nav-surface))] text-foreground border-border">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2 text-foreground"><WebparkLogo onDark={theme === "dark"} className="h-7" /> <span className="text-base">ParkTalk</span></SheetTitle>
          </SheetHeader>
          <nav className="mt-6 space-y-1" aria-label="เมนูหลัก">
            {nav.map((item) => navLink(item, true))}
            {reportEntries.map((entry) => navLink(entry, true))}
          </nav>
        </SheetContent>
      </Sheet>

      <GlobalSearch open={searchOpen} onOpenChange={setSearchOpen} />

      {bare ? (
        <div className="flex-1 min-h-0 flex flex-col">{children}</div>
      ) : (
        <main className="flex-1 min-w-0 overflow-y-auto scroll-thin">
          <div className={cn("py-6 space-y-5", wide ? "px-4 sm:px-6" : "container max-w-6xl", contentClassName)}>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="min-w-0">
                <h1 className="text-2xl font-bold truncate">{title}</h1>
                {subtitle && <p className="text-sm text-muted-foreground mt-0.5">{subtitle}</p>}
              </div>
              {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
            </div>
            {children}
          </div>
        </main>
      )}
    </div>
  );
}
