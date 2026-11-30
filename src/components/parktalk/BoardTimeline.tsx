import { addDays, differenceInCalendarDays, format, isSameDay, isWeekend, startOfDay } from "date-fns";
import { th } from "date-fns/locale";
import { useEffect, useState } from "react";
import { EmptyState } from "./EmptyState";
import { UserAvatar } from "./UserAvatar";
import { STATUS_LABEL } from "@/lib/parktalk/constants";
import { timeStatus } from "@/lib/parktalk/time";
import type { Database, Task } from "@/lib/parktalk/types";
import { cn } from "@/lib/utils";

const DAYS = 28;
const DAY_W = 36;

/** Simple timeline: one bar per card from its start (or creation) to its due date. */
export function BoardTimeline({ tasks, db, onOpen }: { tasks: Task[]; db: Database; onOpen: (id: string) => void }) {
  const [today, setToday] = useState(() => startOfDay(new Date()));
  useEffect(() => {
    const tomorrow = addDays(startOfDay(new Date()), 1);
    const timer = window.setTimeout(() => setToday(startOfDay(new Date())), tomorrow.getTime() - Date.now());
    return () => window.clearTimeout(timer);
  }, [today]);
  const start = addDays(today, -7);
  const days = Array.from({ length: DAYS }, (_, i) => addDays(start, i));
  const todayX = differenceInCalendarDays(today, start) * DAY_W + DAY_W / 2;
  const rows = tasks
    .filter((t) => t.status !== "documents")
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  if (rows.length === 0) return <EmptyState className="bg-card border-border text-muted-foreground">ไม่มีการ์ดที่ตรงกับฟิลเตอร์</EmptyState>;

  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden w-max min-w-full">
      <div className="flex border-b border-border sticky top-0 bg-card z-10">
        <div className="w-72 shrink-0 px-3 py-2 text-xs font-semibold text-muted-foreground">การ์ด</div>
        {days.map((d) => (
          <div
            key={d.toISOString()}
            style={{ width: DAY_W }}
            className={cn("shrink-0 py-1 text-center text-[11px] leading-tight", isWeekend(d) && "bg-foreground/5", isSameDay(d, today) ? "text-secondary font-bold" : "text-muted-foreground")}
          >
            <div>{format(d, "EEEEE", { locale: th })}</div>
            <div>{format(d, "d")}</div>
          </div>
        ))}
      </div>
      {rows.map((t) => {
        const from = startOfDay(new Date(t.startDate ?? t.createdAt));
        const to = startOfDay(new Date(t.dueDate));
        const a = Math.max(0, differenceInCalendarDays(from, start));
        const b = Math.min(DAYS - 1, differenceInCalendarDays(to, start));
        const visible = b >= 0 && a <= DAYS - 1 && a <= b;
        const ts = timeStatus(t, db.settings);
        const left = a * DAY_W + 3;
        const width = (b - a + 1) * DAY_W - 6;
        const elapsed = Math.max(0, Math.min(width, todayX - left));
        return (
          <button key={t.id} onClick={() => onOpen(t.id)} className="flex w-full items-center border-b border-border hover:bg-foreground/5 text-left">
            <div className="w-72 shrink-0 px-3 py-2 flex items-center gap-2 min-w-0">
              <UserAvatar user={db.users.find((u) => u.id === t.assigneeId)} size="xs" />
              <span className="min-w-0">
                <span className="block text-sm truncate">{t.title}</span>
                <span className="block text-[11px] text-muted-foreground">{t.id} · {STATUS_LABEL[t.status]}</span>
              </span>
            </div>
            <div className="relative h-10" style={{ width: DAYS * DAY_W }}>
              {visible && (
                <div
                  className={cn(
                    "absolute top-2.5 h-5 overflow-hidden rounded-md opacity-90",
                    t.status === "done" ? "bg-emerald-500/60" : "bg-primary",
                    ts === "overdue" && "ring-2 ring-red-500",
                  )}
                  style={{ left, width }}
                  title={`${format(from, "d MMM", { locale: th })} – ${format(to, "d MMM", { locale: th })}`}
                >
                  {t.status !== "done" && elapsed > 0 && (
                    <span className="block h-full bg-secondary theme-light:bg-[hsl(var(--board-today))]" style={{ width: elapsed }} aria-hidden="true" />
                  )}
                </div>
              )}
              <div className="pointer-events-none absolute inset-y-0 w-px bg-amber-200/75 theme-light:bg-amber-700/70" style={{ left: todayX }} aria-hidden="true" />
            </div>
          </button>
        );
      })}
    </div>
  );
}
