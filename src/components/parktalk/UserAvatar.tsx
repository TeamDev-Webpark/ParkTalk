import type { User } from "@/lib/parktalk/types";
import { cn } from "@/lib/utils";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

const COLORS = [
  "bg-sky-500/20 text-sky-300 theme-light:bg-sky-100 theme-light:text-sky-800",
  "bg-amber-500/20 text-amber-300 theme-light:bg-amber-100 theme-light:text-amber-800",
  "bg-emerald-500/20 text-emerald-300 theme-light:bg-emerald-100 theme-light:text-emerald-800",
  "bg-violet-500/20 text-violet-300 theme-light:bg-violet-100 theme-light:text-violet-800",
  "bg-rose-500/20 text-rose-300 theme-light:bg-rose-100 theme-light:text-rose-800",
  "bg-cyan-500/20 text-cyan-300 theme-light:bg-cyan-100 theme-light:text-cyan-800",
];

export function initials(name: string) {
  return name.trim().slice(0, 2);
}

export function UserAvatar({ user, size = "sm", className }: { user?: User | null; size?: "xs" | "sm" | "md"; className?: string }) {
  const dims = size === "xs" ? "h-6 w-6 text-[10px]" : size === "sm" ? "h-8 w-8 text-xs" : "h-10 w-10 text-sm";
  if (!user) {
    return (
      <span className={cn("inline-grid place-items-center rounded-full border border-dashed border-muted-foreground/40 text-muted-foreground", dims, className)} title="ยังไม่มีผู้รับผิดชอบ">
        ?
      </span>
    );
  }
  const color = COLORS[user.id.split("").reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
  return (
    <Avatar className={cn("inline-flex font-semibold", dims, className)} title={user.name}>
      {user.avatarUrl && <AvatarImage src={user.avatarUrl} alt="" className="object-cover" />}
      <AvatarFallback className={color}>{initials(user.name)}</AvatarFallback>
    </Avatar>
  );
}
