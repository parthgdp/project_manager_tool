import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";

export default function Home() {
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  if (me.isPending) return <div className="p-8 text-sm text-slate-500">Loading…</div>;
  if (me.isError) return <div className="p-8 text-sm text-red-600">{me.error.message}</div>;
  const first = me.data.workspaces[0];
  if (first) return <Navigate to={`/w/${first.id}`} replace />;
  return <CreateWorkspace />;
}

export function CreateWorkspace() {
  const [name, setName] = useState("");
  const qc = useQueryClient();
  const navigate = useNavigate();
  const create = useMutation({
    mutationFn: api.createWorkspace,
    onSuccess: async (ws) => {
      await qc.invalidateQueries({ queryKey: ["me"] });
      navigate(`/w/${ws.id}`);
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    create.mutate(name);
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-3">
        <h1 className="text-lg font-semibold">Create your workspace</h1>
        <p className="text-sm text-slate-500">Usually your company or team name.</p>
        <input className="input" placeholder="Acme Inc." value={name} onChange={(e) => setName(e.target.value)} required />
        {create.isError && <p className="text-sm text-red-600">{create.error.message}</p>}
        <button className="btn w-full" disabled={create.isPending}>
          Create workspace
        </button>
      </form>
    </div>
  );
}
