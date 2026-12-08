import { setFavoriteProject } from "@/lib/parktalk/store";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowDownToLine,
  CalendarDays,
  ChevronDown,
  Code2,
  Filter,
  GanttChart,
  History,
  KanbanSquare,
  MoreHorizontal,
  Palette,
  Pencil,
  Plus,
  Star,
  Table2,
  Trash2,
  Users,
  X,
  Zap,
} from "lucide-react";
import AppLayout from "@/components/parktalk/AppLayout";
import { BoardTable } from "@/components/parktalk/BoardTable";
import { BoardTimeline } from "@/components/parktalk/BoardTimeline";
import { EmptyState } from "@/components/parktalk/EmptyState";
import { ReasonDialog } from "@/components/parktalk/ReasonDialog";
import { BoardPermissionsDialog } from "@/components/parktalk/BoardPermissionsDialog";
import { TaskCard } from "@/components/parktalk/TaskCard";
import { TaskFormDialog } from "@/components/parktalk/TaskFormDialog";
import { UserAvatar } from "@/components/parktalk/UserAvatar";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import {
  CREATABLE_STATUSES,
  DEFAULT_LIST_COLORS,
  LABELS,
  LIST_COLOR_PATTERN,
  PRIORITIES,
  PRIORITY_LABEL,
  PRIORITY_RANK,
  STATUS_LABEL,
  STATUS_ORDER,
  STATUS_TH,
  TIME_STATUS_LABEL,
} from "@/lib/parktalk/constants";
import { can, canInProject, canManageBoardPermissions, canViewProject, moveDeniedReason, moveKind, visibleProjects, workingMembers } from "@/lib/parktalk/permissions";
import { run } from "@/lib/parktalk/run";
import { claimTask, createBoard, createBoardList, createTask, deleteBoardList, moveTask, moveTaskToList, renameBoardList, reorderList, setListColor, useCurrentUser, useDb } from "@/lib/parktalk/store";
import { canEditTask } from "@/lib/parktalk/permissions";
import { fmtDateTime, timeStatus } from "@/lib/parktalk/time";
import type { Priority, Task, TaskStatus, TimeStatus } from "@/lib/parktalk/types";
import { useCardDrag, type DropTarget } from "@/lib/parktalk/useCardDrag";
import { useDragPan } from "@/lib/parktalk/useDragPan";
import { cn } from "@/lib/utils";

const ALL = "all";

interface Filters {
  q: string;
  assignee: string;
  priority: "all" | Priority;
  time: "all" | TimeStatus;
  labels: string[];
}
const NO_FILTERS: Filters = { q: "", assignee: ALL, priority: ALL, time: ALL, labels: [] };

function defaultDue(status: TaskStatus) {
  const d = new Date(Date.now() + (status === "documents" ? 60 : 3) * 24 * 3600_000);
  d.setHours(18, 0, 0, 0);
  return d.toISOString();
}

export default function ProjectBoard() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [automationOpen, setAutomationOpen] = useState(false);
  const [colorListId, setColorListId] = useState<string | null>(null);
  const [listAction, setListAction] = useState<{ kind: "rename" | "delete"; id: string; name: string } | null>(null);
  const db = useDb();
  const me = useCurrentUser();
  const scrollerRef = useRef<HTMLDivElement>(null);

  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [createOpen, setCreateOpen] = useState(false);
  const [createStatus, setCreateStatus] = useState<TaskStatus>("todo");
  const [composer, setComposer] = useState<string | null>(null);
  const [newListOpen, setNewListOpen] = useState(false);
  const [revision, setRevision] = useState<{ id: string; target: DropTarget } | null>(null);
  const [pendingDrop, setPendingDrop] = useState<DropTarget | null>(null);
  const [newBoardOpen, setNewBoardOpen] = useState(false);
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const favs = me?.favoriteProjectIds ?? [];

  const project = db.projects.find((p) => p.id === id);
  const canViewBoard = !!project && canViewProject(db, me, project);
  const requestedBoardId = params.get("board");
  const boardId = project?.boards.find((board) => board.id === requestedBoardId)?.id ?? ALL;
  const viewParam = params.get("view");
  const view: "board" | "table" | "timeline" = viewParam === "timeline" || viewParam === "table" ? viewParam : "board";
  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value === null) next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  };

  const tasks = useMemo(() => {
    if (!project || !me) return [];
    const q = filters.q.trim().toLowerCase();
    return db.tasks
      .filter((t) => t.projectId === project.id && (boardId === ALL || t.boardId === boardId))
      .filter((t) =>
        filters.assignee === ALL
          ? true
          : filters.assignee === "mine"
            ? t.assigneeId === me.id || t.collaboratorIds.includes(me.id)
            : filters.assignee === "unassigned"
              ? !t.assigneeId
              : t.assigneeId === filters.assignee,
      )
      .filter((t) => filters.priority === ALL || t.priority === filters.priority)
      .filter((t) => filters.time === ALL || timeStatus(t, db.settings) === filters.time)
      .filter((t) => !filters.labels.length || t.labels.some((l) => filters.labels.includes(l)))
      .filter((t) => !q || `${t.id} ${t.title} ${t.description}`.toLowerCase().includes(q))
      .sort((a, b) => a.order - b.order);
  }, [db, project, me, boardId, filters]);

  useDragPan(scrollerRef, view === "board");

  const { drag, startDrag, guardClick } = useCardDrag(scrollerRef, (taskId, target) => {
    setPendingDrop(target);
    void requestMove(taskId, target).finally(() => {
      setPendingDrop((current) => current === target ? null : current);
    });
  });

  /** Shared by drag-and-drop and the table's list column. */
  async function requestMove(taskId: string, target: DropTarget) {
    const task = db.tasks.find((t) => t.id === taskId);
    if (!task || !me) return;
    if (target.listId) {
      const listId = target.listId;
      await run(() => moveTaskToList(taskId, listId, target.beforeId), "ย้ายการ์ดแล้ว");
      return;
    }
    const denied = moveDeniedReason(db, me, task, target.status);
    if (denied) return void run(() => { throw new Error(denied); });
    if (moveKind(task, target.status) === "revision") return setRevision({ id: taskId, target });
    const sameSpot = !task.listId && task.status === target.status && (target.beforeId ?? null) === nextIdAfter(taskId, target.status);
    if (sameSpot) return;
    await run(
      () => moveTask(taskId, target.status, "", target.beforeId, true),
      task.status === target.status ? undefined : `${taskId} → ${STATUS_LABEL[target.status]}`,
    );
  }

  // card currently right after `taskId` in its list (to skip no-op drops)
  const nextIdAfter = (taskId: string, status: TaskStatus) => {
    const list = db.tasks.filter((t) => t.projectId === project?.id && !t.listId && t.status === status && (boardId === ALL || t.boardId === boardId)).sort((a, b) => a.order - b.order);
    const i = list.findIndex((t) => t.id === taskId);
    return list[i + 1]?.id ?? null;
  };

  if (!me) return null;
  if (!project || !canViewBoard) {
    return (
      <AppLayout title="ไม่พบบอร์ด">
        <EmptyState>
          ไม่พบโครงการ หรือคุณไม่มีสิทธิ์เข้าถึง — <Link className="underline" to="/projects">กลับไปหน้าโครงการทั้งหมด</Link>
        </EmptyState>
      </AppLayout>
    );
  }

  const members = workingMembers(project).map((m) => db.users.find((u) => u.id === m.userId)).filter((u) => u?.active);
  const currentBoard = boardId !== ALL ? boardId : project.boards.find((board) => can(db, me, "createTask", project, board.id))?.id;
  const canCreate = currentBoard !== undefined && can(db, me, "createTask", project, currentBoard);
  const canConfigure = project.boards.length > 0 && canManageBoardPermissions(me, project);
  const listBoard = boardId === ALL ? project.boards[0] : project.boards.find((board) => board.id === boardId);
  const customLists = project.boards
    .filter((board) => boardId === ALL || board.id === boardId)
    .flatMap((board) => (board.lists ?? []).map((list) => ({ ...list, boardId: board.id, boardName: board.name })));
  const columns = [
    ...STATUS_ORDER.map((status) => ({ id: status, status, name: STATUS_LABEL[status], defaultColor: DEFAULT_LIST_COLORS[status], custom: undefined })),
    ...customLists.map((list) => ({ id: list.id, status: "open" as const, name: list.name, defaultColor: DEFAULT_LIST_COLORS.open, custom: list })),
  ];
  const colorList = canConfigure ? columns.find((column) => column.id === colorListId) : undefined;
  const dragged = drag ? db.tasks.find((t) => t.id === drag.id) : null;
  const targetColumn = columns.find((column) => column.id === (drag?.over?.listId ?? drag?.over?.status));
  const targetDenied = dragged && targetColumn
    ? targetColumn.custom
      ? dragged.boardId !== targetColumn.custom.boardId || !canEditTask(db, me, dragged)
        ? "ย้ายได้เฉพาะการ์ดที่แก้ไขได้ในบอร์ดเดียวกัน"
        : null
      : moveDeniedReason(db, me, dragged, targetColumn.status)
    : null;
  const activeFilters =
    (filters.q ? 1 : 0) + (filters.assignee !== ALL ? 1 : 0) + (filters.priority !== ALL ? 1 : 0) + (filters.time !== ALL ? 1 : 0) + filters.labels.length;
  const starred = favs.includes(project.id);
  const reviewer = project.members.find((m) => m.projectRole === "leader")?.userId ?? project.members.find((m) => m.projectRole === "manager")?.userId ?? null;

  const quickAdd = (status: TaskStatus, title: string, custom?: typeof customLists[number]) =>
    run(() =>
      createTask({
        projectId: project.id,
        boardId: custom?.boardId ?? currentBoard ?? "",
        listId: custom?.id,
        title,
        description: "",
        priority: "medium",
        dueDate: defaultDue(status),
        status,
        reviewerId: status === "documents" ? null : reviewer,
      }),
    );

  const listTasks = (status: TaskStatus, listId?: string) =>
    db.tasks.filter((t) => t.projectId === project.id && t.listId === listId && (listId || t.status === status) && (boardId === ALL || t.boardId === boardId));

  const sortList = (status: TaskStatus, by: "due" | "priority", listId?: string) => {
    const ids = listTasks(status, listId)
      .sort((a, b) => (by === "due" ? a.dueDate.localeCompare(b.dueDate) : PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.dueDate.localeCompare(b.dueDate)))
      .map((t) => t.id);
    run(() => reorderList(ids), by === "due" ? "เรียงตามกำหนดส่งแล้ว" : "เรียงตาม Priority แล้ว");
  };

  const activity = db.tasks
    .filter((t) => t.projectId === project.id)
    .flatMap((t) => t.activity.map((a) => ({ ...a, taskId: t.id, taskTitle: t.title })))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 60);

  return (
    <AppLayout title={project.name} bare>
      <div className="flex-1 min-h-0 flex flex-col bg-board text-foreground relative">
        {/* Board header */}
        <div className="shrink-0 border-b border-border bg-[hsl(var(--board-header))]">
          <div className="px-4 py-3 flex flex-wrap items-center gap-3">
            <div className="h-11 w-11 rounded-xl bg-gradient-primary grid place-items-center text-primary-foreground shadow-glow shrink-0">
              <Code2 className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <Link to="/projects" className="text-xs text-muted-foreground hover:text-foreground hover:underline">โครงการทั้งหมด</Link>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="flex min-w-0 max-w-full items-center gap-1.5 text-lg font-bold hover:opacity-90" aria-label={`เปลี่ยนโครงการ: ${project.name}`}>
                    <span className="max-w-[45vw] truncate sm:max-w-80">{project.name}</span>
                    <ChevronDown className="h-5 w-5 opacity-70" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-64">
                  <DropdownMenuLabel>โครงการของฉัน</DropdownMenuLabel>
                  {visibleProjects(db, me).map((p) => (
                    <DropdownMenuItem key={p.id} onSelect={() => navigate(`/projects/${p.id}/board`)}>
                      {favs.includes(p.id) && <Star className="h-3.5 w-3.5 mr-1.5 fill-secondary text-secondary" />}
                      {p.name}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => navigate("/projects")}>ดูโครงการทั้งหมด</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            {/* sub-boards (Frontend / Backend / …) */}
            {project.boards.length > 1 ? (
              <Select value={boardId} onValueChange={(id) => setParam("board", id === ALL ? null : id)}>
                <SelectTrigger aria-label="เลือกบอร์ด" className="w-auto max-w-44 gap-2"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>ทุกบอร์ด</SelectItem>
                  {project.boards.map((board) => <SelectItem key={board.id} value={board.id}>{board.name}</SelectItem>)}
                </SelectContent>
              </Select>
            ) : project.boards[0] && (
              <span className="max-w-36 truncate rounded-md bg-foreground/10 px-2.5 py-1 text-sm text-foreground/80">{project.boards[0].name}</span>
            )}

            <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
              <button className="hidden md:flex -space-x-2 mr-1" onClick={() => navigate(`/projects?manage=${project.id}`)} aria-label="ดูสมาชิก">
                {members.slice(0, 4).map((u) => <UserAvatar key={u!.id} user={u} className="ring-2 ring-[hsl(var(--board-header))]" />)}
                {members.length > 4 && (
                  <span className="h-8 w-8 rounded-full bg-foreground/15 ring-2 ring-[hsl(var(--board-header))] grid place-items-center text-xs font-semibold">+{members.length - 4}</span>
                )}
              </button>
              <HeaderButton onClick={() => navigate(`/projects?manage=${project.id}`)}>
                <Users className="h-4 w-4" /> สมาชิก
              </HeaderButton>
              <button
                onClick={() => run(() => setFavoriteProject(project.id, !starred))}
                className="h-9 w-9 grid place-items-center rounded-lg hover:bg-foreground/10"
                aria-label={starred ? "เลิกติดดาว" : "ติดดาวบอร์ดนี้"}
                aria-pressed={starred}
              >
                <Star className={cn("h-5 w-5", starred ? "fill-secondary text-secondary" : "text-muted-foreground")} />
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="h-9 w-9 grid place-items-center rounded-lg hover:bg-foreground/10" aria-label="เมนูบอร์ด">
                    <MoreHorizontal className="h-5 w-5" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {canInProject(me, project, "createBoard") && <DropdownMenuItem onSelect={() => setNewBoardOpen(true)}>สร้างบอร์ดย่อย</DropdownMenuItem>}
                  {canConfigure && <DropdownMenuItem onSelect={() => setPermissionsOpen(true)}>ตั้งค่าสิทธิ์บอร์ด</DropdownMenuItem>}
                  <DropdownMenuItem onSelect={() => navigate(`/dashboard?project=${project.id}`)}>สรุปโครงการ</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setAutomationOpen(true)}><Zap className="mr-2 h-4 w-4" /> อัตโนมัติ</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4">
            <nav className="flex max-w-full items-center gap-1 overflow-x-auto scroll-thin" aria-label="มุมมองบอร์ด">
              <ViewButton icon={KanbanSquare} label="บอร์ด" active={view === "board"} onClick={() => setParam("view", null)} />
              <ViewButton icon={Table2} label="ตาราง" active={view === "table"} onClick={() => setParam("view", "table")} />
              <ViewButton icon={GanttChart} label="ไทม์ไลน์" active={view === "timeline"} onClick={() => setParam("view", "timeline")} />
              <ViewButton icon={CalendarDays} label="ปฏิทินโครงการ" onClick={() => navigate(`/calendar?project=${project.id}`)} />
            </nav>
            <div className="ml-auto flex flex-wrap items-center justify-end gap-2 pb-2">
              <Button variant="outline" size="icon" aria-label="กิจกรรมล่าสุด" title="กิจกรรมล่าสุด" onClick={() => setActivityOpen(true)}>
                <History className="h-4 w-4" />
              </Button>
              <FilterPopover filters={filters} setFilters={setFilters} members={members.map((u) => ({ id: u!.id, name: u!.name }))} active={activeFilters} />
              {canCreate && (
                <Button onClick={() => { setCreateStatus("todo"); setCreateOpen(true); }}>
                  <Plus className="h-4 w-4" /> สร้างการ์ด
                </Button>
              )}
            </div>
          </div>
        </div>

        {view === "timeline" ? (
          <div className="flex-1 min-h-0 overflow-auto scroll-thin px-4 py-3">
            <BoardTimeline tasks={tasks} db={db} onOpen={(tid) => navigate(`/tasks/${tid}`)} />
          </div>
        ) : view === "table" ? (
          <div className="flex-1 min-h-0 overflow-auto scroll-thin px-4 py-3">
            <BoardTable
              tasks={tasks}
              db={db}
              me={me}
              onOpen={(tid) => navigate(`/tasks/${tid}`)}
              onMove={(tid, status) => requestMove(tid, { status, beforeId: null })}
            />
          </div>
        ) : (
          <div ref={scrollerRef} className="flex-1 min-h-0 overflow-x-auto overflow-y-hidden scroll-thin cursor-grab">
            <div className="flex h-full w-max min-w-full items-start gap-3 px-4 py-3">
              {columns.map(({ id: columnId, status, name, defaultColor, custom }) => {
                const items = tasks.filter((t) => t.listId === custom?.id && (custom || t.status === status));
                const canSort = listTasks(status, custom?.id).every((task) => can(db, me, "assignTask", project, task.boardId));
                const over = targetColumn?.id === columnId;
                const denied = over ? targetDenied : null;
                const color = project.listColors?.[columnId] ?? defaultColor;
                const dropStyle = { borderColor: color, backgroundColor: `color-mix(in srgb, ${color} 12%, transparent)` };
                const creatable = custom ? can(db, me, "createTask", project, custom.boardId) : canCreate && CREATABLE_STATUSES.includes(status);
                const showPlaceholder = drag && over && !denied;
                const waiting = pendingDrop ?? revision?.target;
                const empty = items.length === 0;
                const waitingHere = empty && (waiting?.listId ?? waiting?.status) === columnId;
                const placeholder = showPlaceholder ? (
                  <div
                    key="__placeholder"
                    className="rounded-lg border-2 border-dashed grid place-items-center text-center text-sm text-foreground/80"
                    style={{ ...dropStyle, height: Math.max(72, drag!.height) }}
                  >
                    <span className="flex flex-col items-center gap-1">
                      <ArrowDownToLine className="h-5 w-5" style={{ color }} />
                      วางการ์ดที่นี่
                      <span className="text-xs text-muted-foreground">เพื่อย้ายงานมา {name}</span>
                    </span>
                  </div>
                ) : null;
                const visible = items.filter((t) => t.id !== drag?.id);
                const before = drag?.over?.beforeId;
                const beforeIndex = before ? visible.findIndex((t) => t.id === before) : -1;

                return (
                  <div
                    key={columnId}
                    data-list={status}
                    data-custom-list={custom?.id}
                    className="flex h-full w-60 shrink-0 flex-col sm:w-64 xl:w-72"
                  >
                    <section
                      aria-label={`${name} ${items.length} การ์ด`}
                      className={cn(
                        "flex max-h-full flex-col rounded-xl border border-border bg-[hsl(var(--board-list))] shadow-card motion-safe:transition-colors motion-safe:duration-200",
                        denied && "border-red-500/70",
                      )}
                      style={!denied && (showPlaceholder || waitingHere) ? { borderColor: color } : undefined}
                    >
                      <header className="shrink-0 px-4 pt-4 pb-3 flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h2 className="flex items-start gap-2 text-lg font-semibold leading-snug">
                            <span className="mt-2 h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
                            <span className="min-w-0 break-words">{name}</span>
                          </h2>
                          <p className="mt-1 text-sm text-muted-foreground">{items.length} {custom ? `การ์ด${boardId === ALL && project.boards.length > 1 ? ` · ${custom.boardName}` : ""}` : STATUS_TH[status]}</p>
                        </div>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button className="h-7 w-7 grid place-items-center rounded-md hover:bg-foreground/10 text-muted-foreground" aria-label={`เมนูลิสต์ ${name}`}>
                              <MoreHorizontal className="h-4 w-4" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {canConfigure && (
                              <DropdownMenuItem onSelect={() => setColorListId(columnId)}>
                                <Palette className="mr-2 h-4 w-4" /> เปลี่ยนสีลิสต์
                              </DropdownMenuItem>
                            )}
                            {canConfigure && custom && (
                              <>
                                <DropdownMenuItem onSelect={() => setListAction({ kind: "rename", id: custom.id, name: custom.name })}>
                                  <Pencil className="mr-2 h-4 w-4" /> เปลี่ยนชื่อลิสต์
                                </DropdownMenuItem>
                                <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setListAction({ kind: "delete", id: custom.id, name: custom.name })}>
                                  <Trash2 className="mr-2 h-4 w-4" /> ลบลิสต์
                                </DropdownMenuItem>
                              </>
                            )}
                            {creatable && <DropdownMenuItem onSelect={() => setComposer(columnId)}>เพิ่มการ์ด</DropdownMenuItem>}
                            {creatable && !custom && (
                              <DropdownMenuItem onSelect={() => { setCreateStatus(status); setCreateOpen(true); }}>สร้างการ์ดแบบละเอียด</DropdownMenuItem>
                            )}
                            {canSort && items.length > 1 && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onSelect={() => sortList(status, "due", custom?.id)}>เรียงตามกำหนดส่ง</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => sortList(status, "priority", custom?.id)}>เรียงตาม Priority</DropdownMenuItem>
                              </>
                            )}
                            {!canConfigure && !creatable && !(canSort && items.length > 1) && <DropdownMenuLabel className="font-normal text-muted-foreground">ไม่มีคำสั่งสำหรับลิสต์นี้</DropdownMenuLabel>}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </header>

                      <div data-list-body className="flex-auto min-h-0 overflow-y-auto scroll-thin px-2.5">
                        {denied && <p className="mb-2 rounded-md bg-red-500/15 px-2 py-1.5 text-xs text-red-200 theme-light:text-red-800">{denied}</p>}
                        {empty ? (
                          <div className={cn(
                            "grid motion-safe:transition-[grid-template-rows] motion-safe:duration-200 motion-safe:ease-out",
                            showPlaceholder || waitingHere ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
                          )}>
                            <div className="min-h-0 overflow-hidden">
                              <div className="mb-2 flex h-32 flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed text-sm text-foreground/85" style={dropStyle}>
                                {(showPlaceholder || waitingHere) && (
                                  <>
                                    <ArrowDownToLine className="h-5 w-5" style={{ color }} aria-hidden="true" />
                                    {showPlaceholder ? "วางการ์ดที่นี่" : revision?.target === waiting ? "รอระบุเหตุผล" : "กำลังย้ายการ์ด…"}
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                        ) : null}
                        <div className="space-y-2.5">
                          {visible.map((task, i) => (
                            <div key={task.id} className="space-y-2">
                              {showPlaceholder && i === beforeIndex && placeholder}
                              <TaskCard
                                task={task}
                                db={db}
                                me={me}
                                spacious
                                canClaim={task.openForClaim && can(db, me, "selfAssign", project, task.boardId)}
                                onClaim={(tid) => run(() => claimTask(tid), `รับงาน ${tid} แล้ว`)}
                                onOpen={guardClick((tid) => navigate(`/tasks/${tid}`))}
                                onPointerDown={startDrag}
                              />
                            </div>
                          ))}
                          {!empty && showPlaceholder && beforeIndex === -1 && placeholder}
                          {composer === columnId && (
                            <div className="pb-2">
                              <Composer
                                onAdd={(title) => quickAdd(status, title, custom)}
                                onClose={() => setComposer(null)}
                              />
                            </div>
                          )}
                        </div>
                      </div>

                      {creatable && composer !== columnId && (
                        <button onClick={() => setComposer(columnId)} className="shrink-0 m-2 mt-1 flex items-center gap-2 rounded-lg px-2 py-2 text-sm text-muted-foreground hover:bg-foreground/10 hover:text-foreground">
                          <Plus className="h-4 w-4" /> เพิ่มการ์ด
                        </button>
                      )}
                      {!creatable && empty && !showPlaceholder && !waitingHere && !denied && (
                        <p className="shrink-0 px-4 pb-3 text-xs text-muted-foreground">ลากการ์ดมาที่นี่</p>
                      )}
                    </section>
                  </div>
                );
              })}
              {canConfigure && listBoard && (
                <Button type="button" variant="outline" className="h-11 w-60 shrink-0 self-start text-base sm:w-64 xl:w-72" onClick={() => setNewListOpen(true)}>
                  <Plus className="h-4 w-4" /> เพิ่มลิสต์
                </Button>
              )}
            </div>
          </div>
        )}

        {/* floating copy of the dragged card */}
        {drag && dragged && (
          <div
            className="fixed z-50 pointer-events-none"
            style={{ left: drag.x - drag.offX, top: drag.y - drag.offY, width: drag.width, transform: "rotate(-3deg)" }}
          >
            <TaskCard
              task={dragged} db={db} me={me} ghost spacious
              ghostRingColor={targetDenied ? "rgb(239 68 68 / 0.7)" : targetColumn && (project.listColors?.[targetColumn.id] ?? targetColumn.defaultColor)}
            />
          </div>
        )}
      </div>

      {colorList && (
        <ListColorDialog
          key={`${project.id}/${colorList.id}`}
          name={colorList.name}
          initialColor={project.listColors?.[colorList.id] ?? colorList.defaultColor}
          defaultColor={colorList.defaultColor}
          onClose={() => setColorListId(null)}
          onSave={(color) => run(() => setListColor(project.id, colorList.id, color), "บันทึกสีลิสต์แล้ว")}
        />
      )}
      <AutomationSheet open={automationOpen} onOpenChange={setAutomationOpen} isAdmin={can(db, me, "manageUsers")} />
      <TaskFormDialog open={createOpen} onOpenChange={setCreateOpen} projectId={project.id} boardId={boardId === ALL ? undefined : boardId} status={createStatus} />
      {permissionsOpen && canConfigure && (
        <BoardPermissionsDialog project={project} boardId={boardId === ALL ? undefined : boardId} onClose={() => setPermissionsOpen(false)} />
      )}
      <ReasonDialog
        open={!!revision}
        onOpenChange={(o) => !o && setRevision(null)}
        title={`ส่งกลับแก้ไข ${revision?.id ?? ""}`}
        description={revision ? `ย้ายจาก Review กลับไป ${STATUS_LABEL[revision.target.status]} — ผู้รับผิดชอบจะได้รับแจ้งเตือนพร้อมเหตุผล` : undefined}
        confirmLabel="ส่งกลับแก้ไข"
        onConfirm={(reason) => revision ? run(() => moveTask(revision.id, revision.target.status, reason, revision.target.beforeId, true), "ส่งกลับแก้ไขแล้ว") : false}
      />
      {listBoard && <ReasonDialog
        open={newListOpen}
        onOpenChange={setNewListOpen}
        title="เพิ่มลิสต์"
        description={`บอร์ด ${listBoard.name}`}
        label="ชื่อลิสต์"
        placeholder="เช่น งานด่วน"
        confirmLabel="สร้างลิสต์"
        singleLine
        onConfirm={(name) => run(() => createBoardList(project.id, listBoard.id, name), "สร้างลิสต์แล้ว")}
      />}
      <ReasonDialog
        open={listAction?.kind === "rename"}
        onOpenChange={(o) => !o && setListAction(null)}
        title="เปลี่ยนชื่อลิสต์"
        description={listAction ? `ชื่อปัจจุบัน: ${listAction.name}` : undefined}
        label="ชื่อลิสต์ใหม่"
        placeholder={listAction?.name}
        confirmLabel="บันทึกชื่อ"
        singleLine
        onConfirm={(name) => listAction ? run(() => renameBoardList(project.id, listAction.id, name), "เปลี่ยนชื่อลิสต์แล้ว") : false}
      />
      {listAction?.kind === "delete" && (
        <AlertDialog open onOpenChange={(open) => !open && setListAction(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>ลบลิสต์ {listAction.name}?</AlertDialogTitle>
              <AlertDialogDescription>
                การ์ด {db.tasks.filter((task) => task.listId === listAction.id).length} ใบในลิสต์นี้จะกลับไปอยู่ในคอลัมน์ตามสถานะของแต่ละใบ — การ์ดจะไม่ถูกลบ
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
              <Button variant="destructive" onClick={async () => {
                if (await run(() => deleteBoardList(project.id, listAction.id), "ลบลิสต์แล้ว")) setListAction(null);
              }}>ยืนยันลบลิสต์</Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
      <ReasonDialog
        open={newBoardOpen}
        onOpenChange={setNewBoardOpen}
        title="สร้าง Board ย่อย"
        label="ชื่อ Board"
        placeholder="เช่น Frontend, Backend, QA"
        confirmLabel="สร้าง Board"
        singleLine
        onConfirm={(name) => run(() => createBoard(project.id, name), `สร้าง Board "${name}" แล้ว`)}
      />
      <Sheet open={activityOpen} onOpenChange={setActivityOpen}>
        <SheetContent className="w-full sm:max-w-md overflow-y-auto scroll-thin">
          <SheetHeader>
            <SheetTitle>กิจกรรมล่าสุด</SheetTitle>
            <SheetDescription>{project.name}</SheetDescription>
          </SheetHeader>
          <ol className="mt-4 space-y-3">
            {activity.map((a) => (
              <li key={`${a.taskId}-${a.id}`} className="flex gap-3">
                <UserAvatar user={db.users.find((u) => u.id === a.userId)} size="xs" />
                <button className="min-w-0 text-left text-sm hover:underline" onClick={() => { setActivityOpen(false); navigate(`/tasks/${a.taskId}`); }}>
                  <span className="font-semibold">{db.users.find((u) => u.id === a.userId)?.name ?? "ระบบ"}</span> {a.text}
                  <span className="block text-xs text-muted-foreground truncate">{a.taskId} · {a.taskTitle} · {fmtDateTime(a.createdAt)}</span>
                </button>
              </li>
            ))}
          </ol>
        </SheetContent>
      </Sheet>
    </AppLayout>
  );
}

function HeaderButton({ children, onClick, active }: { children: React.ReactNode; onClick?: () => void; active?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={cn("h-9 inline-flex items-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition-colors", active ? "border-primary bg-primary/25" : "border-border bg-foreground/5 hover:bg-foreground/10")}
    >
      {children}
    </button>
  );
}

function ListColorDialog({ name, initialColor, defaultColor, onClose, onSave }: {
  name: string;
  initialColor: string;
  defaultColor: string;
  onClose: () => void;
  onSave: (color: string | null) => Promise<boolean>;
}) {
  const [color, setColor] = useState(initialColor);
  const [saving, setSaving] = useState(false);
  const valid = LIST_COLOR_PATTERN.test(color);

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>เปลี่ยนสีลิสต์ {name}</DialogTitle>
          <DialogDescription>สีนี้จะแสดงข้างชื่อลิสต์ให้สมาชิกโครงการเห็น</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={async (event) => {
          event.preventDefault();
          if (!valid || saving) return;
          setSaving(true);
          try {
            if (await onSave(color.toLowerCase() === defaultColor ? null : color.toLowerCase())) onClose();
          } finally {
            setSaving(false);
          }
        }}>
          <div className="flex flex-wrap gap-2" role="group" aria-label="สีแนะนำ">
            {Object.entries(DEFAULT_LIST_COLORS).map(([status, value]) => (
              <button
                key={status}
                type="button"
                className="grid h-8 w-8 place-items-center rounded-md border aria-pressed:border-primary aria-pressed:bg-muted"
                aria-label={`สี ${STATUS_LABEL[status as TaskStatus]} ${value}`}
                aria-pressed={color.toLowerCase() === value}
                onClick={() => setColor(value)}
              >
                <span className="h-4 w-4 rounded-full" style={{ backgroundColor: value }} />
              </button>
            ))}
          </div>
          <div className="space-y-2">
            <Label htmlFor="list-color-hex">รหัสสี HEX</Label>
            <div className="flex gap-2">
              <Input type="color" aria-label="เลือกสีเอง" value={valid ? color : defaultColor} onChange={(event) => setColor(event.target.value)} className="w-12 cursor-pointer p-1" />
              <Input id="list-color-hex" value={color} onChange={(event) => setColor(event.target.value.trim())} placeholder="#RRGGBB" maxLength={7} aria-invalid={!valid} className="font-mono" spellCheck={false} />
            </div>
            {!valid && <p className="text-sm text-destructive">ใช้รหัสสีรูปแบบ #RRGGBB</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setColor(defaultColor)} disabled={saving}>ใช้สีเริ่มต้น</Button>
            <Button type="submit" disabled={!valid || saving}>{saving ? "กำลังบันทึก…" : "บันทึกสี"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ViewButton({ icon: Icon, label, active, onClick }: { icon: typeof History; label: string; active?: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn("flex h-11 items-center gap-2 whitespace-nowrap border-b-2 px-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary sm:px-3", active ? "border-primary bg-primary/10 text-foreground" : "border-transparent text-muted-foreground hover:bg-foreground/5 hover:text-foreground")}
    >
      <Icon className="h-4 w-4" />
      {label}
    </button>
  );
}

function Composer({ onAdd, onClose }: { onAdd: (title: string) => Promise<boolean>; onClose: () => void }) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const submit = async () => {
    const title = text.trim();
    if (!title) return;
    if (await onAdd(title)) {
      setText("");
      ref.current?.focus();
    }
  };
  return (
    <div className="space-y-2">
      <Textarea
        ref={ref}
        rows={2}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
          if (e.key === "Escape") onClose();
        }}
        placeholder="ใส่ชื่อการ์ด… (Enter เพื่อเพิ่ม)"
        className="bg-raised border-border text-sm resize-none"
        aria-label="ชื่อการ์ดใหม่"
      />
      <div className="flex items-center gap-2">
        <Button size="sm" onClick={submit} disabled={!text.trim()}>เพิ่มการ์ด</Button>
        <button onClick={onClose} className="h-8 w-8 grid place-items-center rounded-md hover:bg-foreground/10" aria-label="ยกเลิก">
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

function FilterPopover({ filters, setFilters, members, active }: { filters: Filters; setFilters: (f: Filters) => void; members: { id: string; name: string }[]; active: number }) {
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setFilters({ ...filters, [k]: v });
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button className={cn("h-10 inline-flex items-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition-colors", active ? "border-primary bg-primary/25" : "border-border bg-foreground/5 hover:bg-foreground/10")}>
          <Filter className="h-4 w-4" /> ตัวกรอง
          {active > 0 && <span className="min-w-5 h-5 px-1 rounded-full bg-primary text-[11px] font-bold grid place-items-center">{active}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="f-q">คำค้นหา</Label>
          <Input id="f-q" value={filters.q} onChange={(e) => set("q", e.target.value)} placeholder="รหัสงาน ชื่องาน รายละเอียด" className="h-9" />
        </div>
        <div className="space-y-1.5">
          <Label>ผู้รับผิดชอบ</Label>
          <Select value={filters.assignee} onValueChange={(v) => set("assignee", v)}>
            <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>ทุกคน</SelectItem>
              <SelectItem value="mine">การ์ดของฉัน</SelectItem>
              <SelectItem value="unassigned">ยังไม่มอบหมาย</SelectItem>
              {members.map((u) => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1.5">
            <Label>Priority</Label>
            <Select value={filters.priority} onValueChange={(v) => set("priority", v as Filters["priority"])}>
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>ทั้งหมด</SelectItem>
                {PRIORITIES.map((p) => <SelectItem key={p} value={p}>{PRIORITY_LABEL[p]}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>กำหนดส่ง</Label>
            <Select value={filters.time} onValueChange={(v) => set("time", v as Filters["time"])}>
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>ทั้งหมด</SelectItem>
                {(["overdue", "due_soon", "on_track"] as TimeStatus[]).map((t) => <SelectItem key={t} value={t}>{TIME_STATUS_LABEL[t]}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label>ป้าย</Label>
          <div className="grid grid-cols-2 gap-1.5">
            {LABELS.map((l) => (
              <label key={l.key} className="flex items-center gap-2 text-sm cursor-pointer">
                <Checkbox
                  checked={filters.labels.includes(l.key)}
                  onCheckedChange={(v) => set("labels", v ? [...filters.labels, l.key] : filters.labels.filter((x) => x !== l.key))}
                />
                <span className={cn("h-2 w-6 rounded-full", l.bar)} />
                {l.name}
              </label>
            ))}
          </div>
        </div>
        <Button variant="outline" size="sm" className="w-full" disabled={!active} onClick={() => setFilters(NO_FILTERS)}>ล้างฟิลเตอร์</Button>
      </PopoverContent>
    </Popover>
  );
}

function AutomationSheet({ isAdmin, open, onOpenChange }: { isAdmin: boolean; open: boolean; onOpenChange: (open: boolean) => void }) {
  const db = useDb();
  const s = db.settings;
  const recurring = db.tasks.filter((t) => t.recurrence !== "none" && t.status !== "done").length;
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="space-y-4 overflow-y-auto text-sm">
        <SheetHeader>
          <SheetTitle>กฎอัตโนมัติ</SheetTitle>
          <SheetDescription>การแจ้งเตือนและงานเกิดซ้ำที่ตั้งค่าไว้ในระบบ</SheetDescription>
        </SheetHeader>
        <ul className="space-y-2 text-muted-foreground">
          <li>• แจ้งเตือนผู้รับผิดชอบก่อนครบกำหนด {s.reminderHours.join(" / ")} ชม.</li>
          <li>• งานเลยกำหนด แจ้งทันทีและเตือนซ้ำทุก {s.overdueRepeatHours} ชม.</li>
          <li>• แจ้งหัวหน้าทีมเมื่อเลยกำหนดเกิน {s.escalateAfterHours} ชม.</li>
          <li>• ส่ง Review → แจ้งผู้ตรวจรับ, ส่งกลับแก้ไข → แจ้งผู้รับผิดชอบ</li>
          <li>• งานเกิดซ้ำ {recurring} งาน สร้างรอบใหม่เมื่อปิดงาน</li>
          <li>• อีเมล{s.emailEnabled ? "เปิด" : "ปิด"}อยู่{s.workingHoursOnly ? ` (ส่งเฉพาะ ${s.workStart}–${s.workEnd})` : ""}</li>
        </ul>
        {isAdmin && (
          <Button asChild size="sm" variant="outline" className="w-full"><Link to="/admin/settings">แก้ไขกฎ</Link></Button>
        )}
      </SheetContent>
    </Sheet>
  );
}
