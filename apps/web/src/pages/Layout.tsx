import { NavLink, Outlet } from "react-router";
import { useQuery } from "@tanstack/react-query";
import type { MeDto } from "@crewline/shared";
import { api } from "../lib/api";
import { SignOut } from "../App";

const link = ({ isActive }: { isActive: boolean }) =>
  `block rounded-md px-2 py-1.5 text-sm ${isActive ? "bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300" : "hover:bg-slate-100 dark:hover:bg-slate-800"}`;

export default function Layout({ me }: { me: MeDto }) {
  const org = me.org!;
  const workspaces = useQuery({ queryKey: ["workspaces"], queryFn: api.workspaces });
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="border-b border-slate-200 p-4 md:w-60 md:shrink-0 md:border-b-0 md:border-r dark:border-slate-800">
        <div className="text-lg font-semibold">{org.name}</div>
        <div className="mb-4 text-xs text-slate-500">{org.plan} plan · {org.role}</div>
        <nav className="space-y-1">
          <NavLink to="/" end className={link}>All workspaces</NavLink>
          {workspaces.data?.map((w) => (
            <NavLink key={w.id} to={`/w/${w.id}`} className={link}>
              {w.visibility === "private" ? "🔒 " : ""}{w.name}
            </NavLink>
          ))}
          {org.role === "admin" && <NavLink to="/admin" className={link}>Admin</NavLink>}
        </nav>
        <div className="mt-6 text-xs text-slate-500">
          {me.user.email}
          <div><SignOut /></div>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-4 md:p-8">
        <Outlet />
      </main>
    </div>
  );
}
