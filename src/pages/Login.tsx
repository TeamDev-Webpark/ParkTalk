import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { BellRing, CalendarDays, KanbanSquare, ShieldCheck } from "lucide-react";
import { WebparkLogo } from "@/components/parktalk/ParkTalkLogo";
import { ThemeToggle } from "@/components/parktalk/ThemeToggle";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { login, restoreSession, useCurrentUser, useDb, useSessionLoading, useSessionError } from "@/lib/parktalk/store";
import { useAppTheme } from "@/lib/parktalk/theme";

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const db = useDb();
  const current = useCurrentUser();
  const { theme } = useAppTheme();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const restoring = useSessionLoading();
  const sessionError = useSessionError();

  const from = (location.state as { from?: string } | null)?.from;
  if (current) return <Navigate to={from ?? (current.role === "super_admin" ? "/admin" : "/dashboard")} replace />;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const user = await login(email, password, remember);
      toast.success(`ยินดีต้อนรับ ${user.name}`);
      navigate(from ?? (user.role === "super_admin" ? "/admin" : "/dashboard"), { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="relative min-h-screen grid lg:grid-cols-2 bg-background">
      <ThemeToggle className="absolute right-4 top-4 z-10" />
      <section className="relative hidden lg:flex bg-gradient-hero text-foreground p-12 flex-col justify-between overflow-hidden">
        <div className="absolute -bottom-20 -right-20 h-96 w-96 rounded-full bg-cyan-400/20 blur-3xl" />
        <div className="relative flex items-center gap-4">
          <WebparkLogo onDark={theme === "dark"} className="h-12" />
          <span className="h-10 w-px bg-foreground/25" aria-hidden />
          <div>
            <h1 className="text-2xl font-bold tracking-tight">ParkTalk</h1>
            <p className="text-xs uppercase tracking-[0.25em] text-foreground/75">Dev Team Workspace</p>
          </div>
        </div>
        <div className="relative space-y-6">
          <h2 className="text-5xl font-bold leading-tight">
            วางแผนงาน มอบหมายงาน
            <br />
            <span className="text-cyan-300 theme-light:text-cyan-800">ไม่มีงานไหนหลุดกำหนด.</span>
          </h2>
          <p className="text-lg text-foreground/80 max-w-md">
            ศูนย์กลางจัดการงานของทีม Development — กระดาน Kanban ปฏิทินกำหนดส่ง และแจ้งเตือนผ่านอีเมลบริษัท
          </p>
          <div className="flex flex-wrap gap-4 text-sm">
            <span className="flex items-center gap-2"><KanbanSquare className="h-4 w-4 text-cyan-300 theme-light:text-cyan-800" /> Kanban</span>
            <span className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-cyan-300 theme-light:text-cyan-800" /> Calendar</span>
            <span className="flex items-center gap-2"><BellRing className="h-4 w-4 text-cyan-300 theme-light:text-cyan-800" /> Deadline Alerts</span>
            <span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-cyan-300 theme-light:text-cyan-800" /> Role & Permission</span>
          </div>
        </div>
        <div className="relative text-xs text-foreground/70">© {new Date().getFullYear()} {db.settings.companyName}</div>
      </section>

      <section className="flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md space-y-6">
          <div className="lg:hidden flex items-center gap-3">
            <WebparkLogo onDark={theme === "dark"} className="h-8" />
            <span className="h-7 w-px bg-foreground/25" aria-hidden />
            <h1 className="text-xl font-bold">ParkTalk</h1>
          </div>
          <div>
            <h2 className="text-3xl font-bold">เข้าสู่ระบบ</h2>
            <p className="text-muted-foreground mt-1">ใช้อีเมลที่ลงทะเบียนไว้</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div className="space-y-2">
              <Label htmlFor="email">อีเมล</Label>
              <Input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className="h-11" required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">รหัสผ่าน</Label>
              <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-11" required />
            </div>
            {(error || sessionError) && <p className="text-sm text-destructive" role="alert">{error || sessionError}</p>}
            <div className="flex items-center gap-2">
              <Checkbox id="remember-login" checked={remember} disabled={submitting || restoring} onCheckedChange={(checked) => setRemember(checked === true)} />
              <Label htmlFor="remember-login" className="cursor-pointer">จดจำการเข้าสู่ระบบ</Label>
            </div>
            {sessionError && <Button type="button" variant="outline" onClick={() => void restoreSession()}>ลองเชื่อมต่ออีกครั้ง</Button>}
            <Button type="submit" variant="hero" size="lg" className="w-full" disabled={!email || !password || submitting || restoring}>
              {submitting || restoring ? "กำลังเชื่อมต่อ…" : "เข้าสู่ระบบ"}
            </Button>
          </form>
          <p className="text-center text-sm text-muted-foreground">
            ยังไม่มีบัญชีใช้งาน <Link to="/register" className="font-medium text-primary hover:underline">ลงทะเบียน</Link>
          </p>
        </div>
      </section>
    </main>
  );
}
