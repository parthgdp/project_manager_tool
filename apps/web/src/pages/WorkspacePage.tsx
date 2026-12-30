import { useState, type FormEvent } from "react";
import { useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";

export default function WorkspacePage() {
  const { workspaceId = "" } = useParams();
  const ws = useQuery({ queryKey: ["workspace", workspaceId], queryFn: () => api.workspace(workspaceId) });

  if (ws.isPending) return <p className="text-sm text-slate-500">Loading…</p>;
  if (ws.isError) return <p className="text-sm text-red-600">{ws.error.message}</p>;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">{ws.data.name}</h1>
        <p className="text-sm text-slate-500">
          {ws.data.visibility === "open" ? "Open to everyone in your organization" : "Private workspace"}
          {!ws.data.canEdit && " · read-only"}
        </p>
      </header>
      <div className="grid gap-6 lg:grid-cols-2">
        <Projects workspaceId={workspaceId} canEdit={ws.data.canEdit} />
        <Members workspaceId={workspaceId} canManage={ws.data.canManage} />
      </div>
    </div>
  );
}

function Projects({ workspaceId, canEdit }: { workspaceId: string; canEdit: boolean }) {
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
        {list.data?.map((p) => <li key={p.id} className="py-2 text-sm">{p.name}</li>)}
      </ul>
      {canEdit && (
        <form onSubmit={submit} className="flex gap-2">
          <input className="input" placeholder="New project name" value={name} onChange={(e) => setName(e.target.value)} required />
          <button className="btn shrink-0" disabled={create.isPending}>Add</button>
        </form>
      )}
      {create.isError && <p className="mt-2 text-sm text-red-600">{create.error.message}</p>}
    </section>
  );
}

function Members({ workspaceId, canManage }: { workspaceId: string; canManage: boolean }) {
  const qc = useQueryClient();
  const [userId, setUserId] = useState("");
  const members = useQuery({ queryKey: ["ws-members", workspaceId], queryFn: () => api.workspaceMembers(workspaceId) });
  const orgMembers = useQuery({ queryKey: ["org-members"], queryFn: api.members, enabled: canManage });
  const add = useMutation({
    mutationFn: () => api.addWorkspaceMember(workspaceId, userId),
    onSuccess: () => {
      setUserId("");
      qc.invalidateQueries({ queryKey: ["ws-members", workspaceId] });
    },
  });
  const candidates = orgMembers.data?.filter((m) => !members.data?.some((w) => w.userId === m.userId)) ?? [];

  function submit(e: FormEvent) {
    e.preventDefault();
    add.mutate();
  }

  return (
    <section className="card">
      <h2 className="mb-3 font-medium">Workspace members</h2>
      <ul className="mb-4 divide-y divide-slate-100 dark:divide-slate-800">
        {members.data?.map((m) => (
          <li key={m.userId} className="flex justify-between py-2 text-sm">
            <span>{m.name} <span className="text-slate-500">{m.email}</span></span>
            <span className="text-slate-500">{m.role}</span>
          </li>
        ))}
      </ul>
      {canManage && candidates.length > 0 && (
        <form onSubmit={submit} className="flex gap-2">
          <select className="input" value={userId} onChange={(e) => setUserId(e.target.value)} required>
            <option value="">Add someone from your organization…</option>
            {candidates.map((m) => <option key={m.userId} value={m.userId}>{m.name} ({m.email})</option>)}
          </select>
          <button className="btn shrink-0" disabled={add.isPending}>Add</button>
        </form>
      )}
      {add.isError && <p className="mt-2 text-sm text-red-600">{add.error.message}</p>}
    </section>
  );
}
