import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { orgRoles, type OrgRole } from "@crewline/shared";
import { api } from "../lib/api";

export default function AdminPage() {
  return (
    <div className="max-w-4xl space-y-6">
      <h1 className="text-2xl font-semibold">Admin</h1>
      <JoinRequests />
      <Members />
      <Domains />
      <AuditLog />
    </div>
  );
}

const roleLabel: Record<OrgRole, string> = { admin: "Admin", member: "Member", viewer: "Viewer (free)" };

function Members() {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  const members = useQuery({ queryKey: ["org-members"], queryFn: api.members });
  const pending = useQuery({ queryKey: ["invites"], queryFn: api.invites });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["org-members"] });
    qc.invalidateQueries({ queryKey: ["invites"] });
  };
  const setRole = useMutation({ mutationFn: (v: { userId: string; role: OrgRole }) => api.setRole(v.userId, v.role), onSuccess: refresh });
  const remove = useMutation({ mutationFn: api.removeMember, onSuccess: refresh });

  const [email, setEmail] = useState("");
  const [role, setRoleInput] = useState<OrgRole>("member");
  const [link, setLink] = useState<string | null>(null);
  const invite = useMutation({
    mutationFn: () => api.invite({ email, role }),
    onSuccess: (inv) => {
      setEmail("");
      // Invite emails arrive in week 5; until then, share the link by hand.
      setLink(`${window.location.origin}/invite/${inv.token}`);
      refresh();
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setLink(null);
    invite.mutate();
  }

  const error = setRole.error ?? remove.error;
  return (
    <section className="card">
      <h2 className="mb-3 font-medium">Members</h2>
      <ul className="mb-4 divide-y divide-slate-100 dark:divide-slate-800">
        {members.data?.map((m) => (
          <li key={m.userId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span>{m.name} <span className="text-slate-500">{m.email}</span></span>
            <span className="flex items-center gap-2">
              <select
                className="input w-36 py-1"
                value={m.role}
                onChange={(e) => setRole.mutate({ userId: m.userId, role: e.target.value as OrgRole })}
              >
                {orgRoles.map((r) => <option key={r} value={r}>{roleLabel[r]}</option>)}
              </select>
              {m.userId !== me.data?.user.id && (
                <button
                  className="btn-ghost py-1 text-red-600"
                  onClick={() => window.confirm(`Remove ${m.email}? They'll be signed out everywhere.`) && remove.mutate(m.userId)}
                >
                  Remove
                </button>
              )}
            </span>
          </li>
        ))}
        {pending.data?.map((i) => (
          <li key={i.id} className="flex justify-between py-2 text-sm text-slate-500">
            <span>{i.email} (invited)</span>
            <span>{roleLabel[i.role]}</span>
          </li>
        ))}
      </ul>
      {error && <p className="mb-2 text-sm text-red-600">{error.message}</p>}
      <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row">
        <input className="input" type="email" placeholder="coworker@yourcompany.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <select className="input sm:w-40" value={role} onChange={(e) => setRoleInput(e.target.value as OrgRole)}>
          {orgRoles.map((r) => <option key={r} value={r}>{roleLabel[r]}</option>)}
        </select>
        <button className="btn shrink-0" disabled={invite.isPending}>Invite</button>
      </form>
      {invite.isError && <p className="mt-2 text-sm text-red-600">{invite.error.message}</p>}
      {link && (
        <p className="mt-2 break-all rounded bg-slate-100 p-2 text-xs dark:bg-slate-800">
          Send this link to them: <span className="font-mono">{link}</span>
        </p>
      )}
    </section>
  );
}

function Domains() {
  const qc = useQueryClient();
  const domains = useQuery({ queryKey: ["domains"], queryFn: api.domains });
  const refresh = () => qc.invalidateQueries({ queryKey: ["domains"] });
  const [domain, setDomain] = useState("");
  const add = useMutation({ mutationFn: () => api.addDomain(domain), onSuccess: () => { setDomain(""); refresh(); } });
  const verify = useMutation({ mutationFn: api.verifyDomain, onSuccess: refresh });
  const remove = useMutation({ mutationFn: api.removeDomain, onSuccess: refresh });
  const anyVerified = domains.data?.some((d) => d.verified);

  function submit(e: FormEvent) {
    e.preventDefault();
    add.mutate();
  }

  return (
    <section className="card">
      <h2 className="mb-1 font-medium">Company domains</h2>
      <p className="mb-3 text-xs text-slate-500">
        {anyVerified
          ? "Only people with these email domains can be invited, and coworkers who sign up with them can ask to join."
          : "No verified domain yet, so your organization is invite-only. Verify your company domain to restrict invites to it."}
      </p>
      <ul className="mb-4 space-y-2">
        {domains.data?.map((d) => (
          <li key={d.id} className="rounded border border-slate-200 p-3 text-sm dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">{d.domain}</span>
              <span className="flex items-center gap-2">
                {d.verified ? (
                  <span className="text-green-700 dark:text-green-400">Verified</span>
                ) : (
                  <button className="btn py-1" disabled={verify.isPending} onClick={() => verify.mutate(d.id)}>Verify</button>
                )}
                <button className="btn-ghost py-1 text-red-600" onClick={() => remove.mutate(d.id)}>Remove</button>
              </span>
            </div>
            {!d.verified && (
              <p className="mt-2 break-all text-xs text-slate-500">
                Add this TXT record to {d.domain} at your DNS provider, then click Verify:{" "}
                <span className="font-mono">{d.txtRecord}</span>
              </p>
            )}
          </li>
        ))}
      </ul>
      {(verify.error ?? remove.error) && <p className="mb-2 text-sm text-red-600">{(verify.error ?? remove.error)!.message}</p>}
      <form onSubmit={submit} className="flex gap-2">
        <input className="input" placeholder="yourcompany.com" value={domain} onChange={(e) => setDomain(e.target.value)} required />
        <button className="btn shrink-0" disabled={add.isPending}>Add domain</button>
      </form>
      {add.isError && <p className="mt-2 text-sm text-red-600">{add.error.message}</p>}
    </section>
  );
}

function JoinRequests() {
  const qc = useQueryClient();
  const reqs = useQuery({ queryKey: ["join-requests"], queryFn: api.joinRequests });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["join-requests"] });
    qc.invalidateQueries({ queryKey: ["org-members"] });
  };
  const approve = useMutation({ mutationFn: (v: { id: string; role: OrgRole }) => api.approveJoin(v.id, v.role), onSuccess: refresh });
  const reject = useMutation({ mutationFn: api.rejectJoin, onSuccess: refresh });
  if (!reqs.data?.length) return null;
  return (
    <section className="card border-amber-300 dark:border-amber-800">
      <h2 className="mb-3 font-medium">Requests to join</h2>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {reqs.data.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span>{r.name} <span className="text-slate-500">{r.email}</span></span>
            <span className="flex gap-2">
              <button className="btn py-1" onClick={() => approve.mutate({ id: r.id, role: "viewer" })}>Approve as Viewer</button>
              <button className="btn-ghost py-1" onClick={() => approve.mutate({ id: r.id, role: "member" })}>as Member</button>
              <button className="btn-ghost py-1 text-red-600" onClick={() => reject.mutate(r.id)}>Decline</button>
            </span>
          </li>
        ))}
      </ul>
      {approve.isError && <p className="mt-2 text-sm text-red-600">{approve.error.message}</p>}
    </section>
  );
}

function AuditLog() {
  const log = useQuery({ queryKey: ["audit"], queryFn: api.audit });
  return (
    <section className="card">
      <h2 className="mb-3 font-medium">Audit log</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="text-slate-500">
            <tr><th className="py-1 pr-3">When</th><th className="pr-3">Who</th><th className="pr-3">Action</th><th className="pr-3">Target</th><th>IP</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {log.data?.map((e) => (
              <tr key={e.id} className={e.action.startsWith("security.") ? "text-red-700 dark:text-red-400" : ""}>
                <td className="whitespace-nowrap py-1 pr-3">{new Date(e.createdAt).toLocaleString()}</td>
                <td className="pr-3">{e.actorEmail ?? "—"}</td>
                <td className="pr-3 font-mono">{e.action}</td>
                <td className="max-w-48 truncate pr-3">{e.target ?? ""}</td>
                <td>{e.ipAddress ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
