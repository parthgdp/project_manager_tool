import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { OrgDto, WorkspaceVisibility } from "@crewline/shared";
import { api } from "../lib/api";

export default function WorkspaceList({ org }: { org: OrgDto }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const list = useQuery({ queryKey: ["workspaces"], queryFn: api.workspaces });
  const [name, setName] = useState("");
  const [visibility, setVisibility] = useState<WorkspaceVisibility>("open");
  const create = useMutation({
    mutationFn: () => api.createWorkspace({ name, visibility }),
    onSuccess: async (ws) => {
      await qc.invalidateQueries({ queryKey: ["workspaces"] });
      navigate(`/w/${ws.id}`);
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    create.mutate();
  }

  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold">Workspaces</h1>
      <section className="card">
        {list.data?.length === 0 && <p className="text-sm text-slate-500">No workspaces yet.</p>}
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {list.data?.map((w) => (
            <li key={w.id} className="flex justify-between py-2 text-sm">
              <Link className="text-indigo-600 hover:underline" to={`/w/${w.id}`}>{w.name}</Link>
              <span className="text-slate-500">{w.visibility === "open" ? `Everyone at ${org.name}` : "Private"}</span>
            </li>
          ))}
        </ul>
      </section>
      {org.role !== "viewer" && (
        <form onSubmit={submit} className="card space-y-3">
          <h2 className="font-medium">New workspace</h2>
          <input className="input" placeholder="e.g. Marketing" value={name} onChange={(e) => setName(e.target.value)} required />
          <select className="input" value={visibility} onChange={(e) => setVisibility(e.target.value as WorkspaceVisibility)}>
            <option value="open">Open: everyone at {org.name} can view</option>
            <option value="private">Private: only people you add</option>
          </select>
          {create.isError && <p className="text-sm text-red-600">{create.error.message}</p>}
          <button className="btn" disabled={create.isPending}>Create workspace</button>
        </form>
      )}
    </div>
  );
}
