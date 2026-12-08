import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import ErrorBoundary from "./components/ErrorBoundary.tsx";
import AdminLayout from "./components/parktalk/AdminLayout";
import { refreshWorkspace, restoreSession, useCurrentUser, useDb, useSessionLoading } from "./lib/parktalk/store";
import { can } from "./lib/parktalk/permissions";
import { AppThemeContext, type AppTheme } from "./lib/parktalk/theme";
import Login from "./pages/Login.tsx";
import Register from "./pages/Register";
import Dashboard from "./pages/Dashboard.tsx";
import MyTasks from "./pages/MyTasks.tsx";
import Projects from "./pages/Projects.tsx";
import ProjectBoard from "./pages/ProjectBoard.tsx";
import TaskDetail from "./pages/TaskDetail.tsx";
import Workload from "./pages/Workload.tsx";
import CalendarPage from "./pages/CalendarPage.tsx";
import Notifications from "./pages/Notifications.tsx";
import ProfileSettings from "./pages/ProfileSettings.tsx";
import AdminUsers from "./pages/admin/AdminUsers.tsx";
import AdminDashboard from "./pages/admin/AdminDashboard.tsx";
import AdminPermissions from "./pages/admin/AdminPermissions.tsx";
import AdminSettings from "./pages/admin/AdminSettings.tsx";
import AdminViewAsUser from "./pages/admin/AdminViewAsUser.tsx";
import AdminAuditLogs, { ProjectHistory } from "./pages/admin/AdminAuditLogs.tsx";
import NotFound from "./pages/NotFound.tsx";

/** Sends anyone not logged in to /login, remembering where they were going. */
function RequireAuth() {
  const user = useCurrentUser();
  const location = useLocation();
  const loading = useSessionLoading();
  if (loading) return <main className="p-6" role="status">กำลังโหลดข้อมูล…</main>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}

function RequireHistory() {
  const db = useDb();
  const user = useCurrentUser();
  if (can(db, user, "manageUsers")) return <Navigate to="/admin/audit-logs" replace />;
  return can(db, user, "viewAuditLog") ? <ProjectHistory /> : <Navigate to="/dashboard" replace />;
}

function RequireAdmin() {
  const db = useDb();
  const user = useCurrentUser();
  return can(db, user, "manageUsers") ? <AdminLayout /> : <Navigate to="/dashboard" replace />;
}

const App = () => {
  const userId = useCurrentUser()?.id;
  const themeKey = userId ? `parktalk-theme:${userId}` : "parktalk-theme:guest";
  const [themeChoice, setThemeChoice] = useState<{ key: string; theme: AppTheme } | null>(null);
  const savedTheme = useMemo(() => {
    try {
      const stored = localStorage.getItem(themeKey)
        ?? (userId ? localStorage.getItem(`parktalk-board-theme:${userId}`) : null);
      return stored === "light" ? "light" : "dark";
    } catch {
      return "dark";
    }
  }, [themeKey, userId]);
  const theme = themeChoice?.key === themeKey ? themeChoice.theme : savedTheme;
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    return () => { delete document.documentElement.dataset.theme; };
  }, [theme]);

  const toggleTheme = () => {
    const next = theme === "light" ? "dark" : "light";
    setThemeChoice({ key: themeKey, theme: next });
    try {
      localStorage.setItem(themeKey, next);
    } catch {
      // Keep the selection for this session when storage is unavailable.
    }
  };

  useEffect(() => {
    void restoreSession();
    const refresh = () => { if (!document.hidden) refreshWorkspace(); };
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return (
    <AppThemeContext.Provider value={{ theme, toggleTheme }}>
      <TooltipProvider>
        <Sonner theme={theme} richColors position="top-right" />
        <ErrorBoundary>
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<Navigate to="/login" replace />} />
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
              <Route element={<RequireAuth />}>
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/my-tasks" element={<MyTasks />} />
                <Route path="/projects" element={<Projects />} />
                <Route path="/projects/:id/board" element={<ProjectBoard />} />
                <Route path="/tasks/:id" element={<TaskDetail />} />
                <Route path="/team/workload" element={<Workload />} />
                <Route path="/calendar" element={<CalendarPage />} />
                <Route path="/notifications" element={<Notifications />} />
                <Route path="/profile" element={<ProfileSettings />} />
                <Route path="/history" element={<RequireHistory />} />
                <Route path="/admin" element={<RequireAdmin />}>
                  <Route index element={<AdminDashboard />} />
                  <Route path="users" element={<AdminUsers />} />
                  <Route path="permissions" element={<AdminPermissions />} />
                  <Route path="view-as" element={<AdminViewAsUser />} />
                  <Route path="settings" element={<AdminSettings />} />
                  <Route path="audit-logs" element={<AdminAuditLogs />} />
                </Route>
              </Route>
              <Route path="*" element={<NotFound />} />
            </Routes>
          </BrowserRouter>
        </ErrorBoundary>
      </TooltipProvider>
    </AppThemeContext.Provider>
  );
};

export default App;
