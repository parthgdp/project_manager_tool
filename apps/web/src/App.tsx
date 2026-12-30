import { Navigate, Route, Routes, useLocation } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { authClient } from "./lib/auth";
import { api } from "./lib/api";
import AuthPage from "./pages/AuthPage";
import Onboarding from "./pages/Onboarding";
import AcceptInvite from "./pages/AcceptInvite";
import Layout from "./pages/Layout";
import WorkspaceList from "./pages/WorkspaceList";
import WorkspacePage from "./pages/WorkspacePage";
import AdminPage from "./pages/AdminPage";

export default function App() {
  const { data: session, isPending } = authClient.useSession();
  const location = useLocation();

  if (isPending) return <Loading />;

  if (!session) {
    return (
      <Routes>
        <Route path="/signin" element={<AuthPage />} />
        <Route path="*" element={<Navigate to={`/signin?next=${encodeURIComponent(location.pathname)}`} replace />} />
      </Routes>
    );
  }
  return <SignedIn />;
}

function SignedIn() {
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  if (me.isPending) return <Loading />;
  if (me.isError) return <Centered><p className="text-red-600">{me.error.message}</p></Centered>;

  if (me.data.deactivated) {
    return (
      <Centered>
        <p>Your access to this organization was removed. Contact your admin.</p>
        <SignOut />
      </Centered>
    );
  }

  // Not in an org yet: create one, request to join, or accept an invite link.
  if (!me.data.org) {
    return (
      <Routes>
        <Route path="/invite/:token" element={<AcceptInvite />} />
        <Route path="/signin" element={<AfterSignIn />} />
        <Route path="*" element={<Onboarding me={me.data} />} />
      </Routes>
    );
  }

  const isAdmin = me.data.org.role === "admin";
  return (
    <Routes>
      <Route element={<Layout me={me.data} />}>
        <Route path="/" element={<WorkspaceList org={me.data.org} />} />
        <Route path="/w/:workspaceId" element={<WorkspacePage />} />
        {isAdmin && <Route path="/admin" element={<AdminPage />} />}
      </Route>
      <Route path="/invite/:token" element={<AlreadyInOrg />} />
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

function AlreadyInOrg() {
  return (
    <Centered>
      <p>You already belong to an organization, so this invite can't be used with this account.</p>
      <a className="text-indigo-600" href="/">Go to your workspace</a>
    </Centered>
  );
}

export function SignOut() {
  return (
    <button className="btn-ghost px-0" onClick={() => authClient.signOut().then(() => location.assign("/"))}>
      Sign out
    </button>
  );
}

export const Loading = () => <div className="p-8 text-sm text-slate-500">Loading…</div>;

export function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="card w-full max-w-md space-y-3 text-sm">{children}</div>
    </div>
  );
}
