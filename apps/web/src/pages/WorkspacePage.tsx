import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { planLimits, type Role } from "@crewline/shared";
import { api } from "../lib/api";
import { authClient } from "../lib/auth";

export default function WorkspacePage() {
  const { workspaceId = "" } = useParams();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  const ws = me.data?.workspaces.find((w) => w.id === workspaceId);

  if (me.isPending) return <div className="p-8 text-sm text-slate-500">Loading…</div>;
  if (!ws) return <div className="p-8 text-sm">Workspace not found. <Link className="text-indigo-600" to="/">Go home</Link></div>;

  const canManage = ws.role === "owner" || ws.role === "admin";
  const canCreate = ws.role !== "guest";

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="border-b border-slate-200 p-4 md:w-60 md:border-b-0 md:border-r dark:border-slate-800">
        <div className="mb-4 text-lg font-semibold">Crewline</div>
        <nav className="space-y-1">
          {me.data!.workspaces.map((w) => (
            <Link
              key={w.id}
              to={`/w/${w.id}`}
              className={`block rounded-md px-2 py-1.5 text-sm ${w.id === workspaceId ? "bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300" : "hover:bg-slate-100 dark:hover:bg-slate-800"}`}
            >
              {w.name}
            </Link>
          ))}
        </nav>
        <div className="mt-6 text-xs text-slate-500">
          Signed in as {me.data!.user.email}
          <button className="btn-ghost mt-1 w-full justify-start px-0" onClick={() => authClient.signOut()}>
            Sign out
          </button>
        </div>
      </aside>

      <main className="flex-1 space-y-6 p-4 md:p-8">
        <header>
          <h1 className="text-2xl font-semibold">{ws.name}</h1>
          <p className="text-sm text-slate-500">
            {ws.plan} plan · you are {ws.role}
          </p>
        </header>
        <div className="grid gap-6 lg:grid-cols-2">
          <Projects workspaceId={workspaceId} canCreate={canCreate} />
          <Members workspaceId={workspaceId} canManage={canManage} isOwner={ws.role === "owner"} plan={ws.plan} />
        </div>
      </main>
    </div>
  );
}

function Projects({ workspaceId, canCreate }: { workspaceId: string; canCreate: boolean }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const list = useQuery({ queryKey: ["projects", workspaceId], queryFn: () => api.projects(workspaceId) });
  const create = useMutation({
    mutationFn: (n: string) => api.createProject(workspaceId, n),
    onSuccess: () => {
      setName("");
      qc.invalidateQueries({ queryKey: ["projects", workspaceId] });
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    create.mutate(name);
  }

  return (
    <section className="card">
      <h2 className="mb-3 font-medium">Projects</h2>
      {list.data?.length === 0 && <p className="mb-3 text-sm text-slate-500">No projects yet.</p>}
      <ul className="mb-4 divide-y divide-slate-100 dark:divide-slate-800">
        {list.data?.map((p) => (
          <li key={p.id} className="py-2 text-sm">{p.name}</li>
        ))}
      </ul>
      {canCreate && (
        <form onSubmit={submit} className="flex gap-2">
          <input className="input" placeholder="New project name" value={name} onChange={(e) => setName(e.target.value)} required />
          <button className="btn shrink-0" disabled={create.isPending}>Add</button>
        </form>
      )}
      {create.isError && <p className="mt-2 text-sm text-red-600">{create.error.message}</p>}
    </section>
  );
}

function Members({
  workspaceId,
  canManage,
  isOwner,
  plan,
}: {
  workspaceId: string;
  canManage: boolean;
  isOwner: boolean;
  plan: keyof typeof planLimits;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Exclude<Role, "owner">>("member");
  const [link, setLink] = useState<string | null>(null);
  const list = useQuery({ queryKey: ["members", workspaceId], queryFn: () => api.members(workspaceId) });
  const invite = useMutation({
    mutationFn: () => api.invite(workspaceId, { email, role }),
    onSuccess: (inv) => {
      setEmail("");
      // Invite emails arrive in week 5; until then, share the link by hand.
      setLink(`${window.location.origin}/invite/${inv.token}`);
    },
  });

  const billable = list.data?.filter((m) => m.role !== "guest").length ?? 0;

  function submit(e: FormEvent) {
    e.preventDefault();
    setLink(null);
    invite.mutate();
  }

  return (
    <section className="card">
      <h2 className="mb-1 font-medium">Members</h2>
      <p className="mb-3 text-xs text-slate-500">
        {billable} of {planLimits[plan].members} member seats used · guests are always free
      </p>
      <ul className="mb-4 divide-y divide-slate-100 dark:divide-slate-800">
        {list.data?.map((m) => (
          <li key={m.userId} className="flex justify-between py-2 text-sm">
            <span>{m.name} <span className="text-slate-500">{m.email}</span></span>
            <span className="text-slate-500">{m.role}</span>
          </li>
        ))}
      </ul>
      {canManage && (
        <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row">
          <input className="input" type="email" placeholder="teammate@company.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <select className="input sm:w-32" value={role} onChange={(e) => setRole(e.target.value as typeof role)}>
            <option value="member">Member</option>
            <option value="guest">Guest</option>
            {isOwner && <option value="admin">Admin</option>}
          </select>
          <button className="btn shrink-0" disabled={invite.isPending}>Invite</button>
        </form>
      )}
      {invite.isError && <p className="mt-2 text-sm text-red-600">{invite.error.message}</p>}
      {link && (
        <p className="mt-2 break-all rounded bg-slate-100 p-2 text-xs dark:bg-slate-800">
          Share this link: <span className="font-mono">{link}</span>
        </p>
      )}
    </section>
  );
}
