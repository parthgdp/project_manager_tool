import { Navigate, Route, Routes, useLocation } from "react-router";
import { authClient } from "./lib/auth";
import AuthPage from "./pages/AuthPage";
import Home from "./pages/Home";
import WorkspacePage from "./pages/WorkspacePage";
import AcceptInvite from "./pages/AcceptInvite";

export default function App() {
  const { data: session, isPending } = authClient.useSession();
  const location = useLocation();

  if (isPending) return <div className="p-8 text-sm text-slate-500">Loading…</div>;

  if (!session) {
    return (
      <Routes>
        <Route path="/signin" element={<AuthPage />} />
        <Route
          path="*"
          element={<Navigate to={`/signin?next=${encodeURIComponent(location.pathname)}`} replace />}
        />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/w/:workspaceId" element={<WorkspacePage />} />
      <Route path="/invite/:token" element={<AcceptInvite />} />
      <Route path="/signin" element={<AfterSignIn />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

/** Once signed in, send the user back to where they were headed (e.g. an invite link). */
function AfterSignIn() {
  const next = new URLSearchParams(useLocation().search).get("next");
  const safe = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
  return <Navigate to={safe} replace />;
}
