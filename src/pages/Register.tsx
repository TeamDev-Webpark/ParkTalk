import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { WebparkLogo } from "@/components/parktalk/ParkTalkLogo";
import { ThemeToggle } from "@/components/parktalk/ThemeToggle";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { request } from "@/lib/parktalk/api";
import { useCurrentUser, useSessionLoading } from "@/lib/parktalk/store";
import { useAppTheme } from "@/lib/parktalk/theme";

const departments = ["Development", "IT", "Product", "QA"];

export default function Register() {
  const user = useCurrentUser();
  const { theme } = useAppTheme();
  const restoring = useSessionLoading();
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");

  if (user) return <Navigate to={user.role === "super_admin" ? "/admin" : "/dashboard"} replace />;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || restoring) return;
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password"));
    if (password !== data.get("confirmation")) {
      setError("รหัสผ่านและรหัสผ่านยืนยันไม่ตรงกัน");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      await request("/auth/register", {
        method: "POST",
        body: JSON.stringify({
          name: data.get("name"),
          email: data.get("email"),
          department: data.get("department"),
          password,
        }),
      });
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "สมัครใช้งานไม่ได้ กรุณาลองอีกครั้ง");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-background px-4 py-8">
      <Card className="w-full max-w-md space-y-5 p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <WebparkLogo onDark={theme === "dark"} className="h-8" />
          <span className="text-lg font-bold">ParkTalk</span>
          <ThemeToggle className="ml-auto" />
        </div>
        {submitted ? (
          <>
            <div role="status" className="space-y-2">
              <h1 className="text-2xl font-bold">สมัครใช้งานสำเร็จ</h1>
              <p className="text-sm text-muted-foreground">เข้าสู่ระบบด้วยอีเมลและรหัสผ่านที่สมัครได้เลย</p>
            </div>
            <Button asChild className="w-full"><Link to="/login">กลับไปหน้าเข้าสู่ระบบ</Link></Button>
          </>
        ) : (
          <>
            <div className="space-y-2">
              <h1 className="text-2xl font-bold">ลงทะเบียนใช้งาน</h1>
              <p className="text-sm text-muted-foreground">สมัครด้วยอีเมลบริษัทของคุณและเริ่มใช้งานได้ทันที</p>
            </div>
            <form className="space-y-4" onSubmit={submit}>
              <fieldset disabled={submitting || restoring} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="register-name">ชื่อ-นามสกุล</Label>
                  <Input id="register-name" name="name" autoComplete="name" maxLength={150} required />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="register-email">อีเมล</Label>
                  <Input id="register-email" name="email" type="email" autoComplete="email" maxLength={255} required />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="register-department">แผนก (ไม่บังคับ)</Label>
                  <select
                    id="register-department"
                    name="department"
                    defaultValue=""
                    className="h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <option value="">ไม่ระบุแผนก</option>
                    {departments.map((department) => (
                      <option key={department} value={department}>{department}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="register-password">รหัสผ่าน</Label>
                  <Input id="register-password" name="password" type="password" autoComplete="new-password" minLength={8} required />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="register-confirmation">ยืนยันรหัสผ่าน</Label>
                  <Input id="register-confirmation" name="confirmation" type="password" autoComplete="new-password" required />
                </div>
                {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
                <Button type="submit" variant="hero" className="w-full">{submitting ? "กำลังสมัคร…" : "สมัครใช้งาน"}</Button>
              </fieldset>
            </form>
            <Link to="/login" className="block text-center text-sm font-medium text-primary hover:underline">กลับไปหน้าเข้าสู่ระบบ</Link>
          </>
        )}
      </Card>
    </main>
  );
}
