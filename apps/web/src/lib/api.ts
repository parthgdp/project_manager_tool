import type {
  AuditDto,
  CreateInviteInput,
  CreateWorkspaceInput,
  DomainDto,
  InviteDto,
  JoinRequestDto,
  MeDto,
  OrgDto,
  OrgMemberDto,
  OrgRole,
  WorkspaceDto,
  WorkspaceRole,
} from "@crewline/shared";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: "include",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error ?? res.statusText, data?.code);
  return data as T;
}

export type Project = { id: string; name: string; description: string | null; createdAt: string };
export type WorkspaceMember = { userId: string; name: string; email: string; role: WorkspaceRole };
export type PendingInvite = { id: string; email: string; role: OrgRole; expiresAt: string };

export const api = {
  me: () => request<MeDto>("GET", "/api/me"),
  createOrg: (name: string) => request<OrgDto>("POST", "/api/orgs", { name }),
  acceptInvite: (token: string) => request<{ orgId: string }>("POST", `/api/invites/${token}/accept`, {}),
  requestToJoin: () => request<{ orgName: string }>("POST", "/api/join-requests", {}),

  // Org admin
  members: () => request<OrgMemberDto[]>("GET", "/api/org/members"),
  setRole: (userId: string, role: OrgRole) => request("PATCH", `/api/org/members/${userId}`, { role }),
  removeMember: (userId: string) => request("DELETE", `/api/org/members/${userId}`),
  invites: () => request<PendingInvite[]>("GET", "/api/org/invites"),
  invite: (input: CreateInviteInput) => request<InviteDto>("POST", "/api/org/invites", input),
  domains: () => request<DomainDto[]>("GET", "/api/org/domains"),
  addDomain: (domain: string) => request<DomainDto>("POST", "/api/org/domains", { domain }),
  verifyDomain: (id: string) => request<DomainDto>("POST", `/api/org/domains/${id}/verify`, {}),
  removeDomain: (id: string) => request("DELETE", `/api/org/domains/${id}`),
  joinRequests: () => request<JoinRequestDto[]>("GET", "/api/org/join-requests"),
  approveJoin: (id: string, role: OrgRole) => request("POST", `/api/org/join-requests/${id}/approve`, { role }),
  rejectJoin: (id: string) => request("POST", `/api/org/join-requests/${id}/reject`, {}),
  audit: () => request<AuditDto[]>("GET", "/api/org/audit"),

  // Workspaces
  workspaces: () => request<WorkspaceDto[]>("GET", "/api/workspaces"),
  workspace: (id: string) => request<WorkspaceDto>("GET", `/api/workspaces/${id}`),
  createWorkspace: (input: CreateWorkspaceInput) => request<WorkspaceDto>("POST", "/api/workspaces", input),
  workspaceMembers: (id: string) => request<WorkspaceMember[]>("GET", `/api/workspaces/${id}/members`),
  addWorkspaceMember: (id: string, userId: string) => request("POST", `/api/workspaces/${id}/members`, { userId }),
  projects: (ws: string) => request<Project[]>("GET", `/api/workspaces/${ws}/projects`),
  createProject: (ws: string, name: string) => request<Project>("POST", `/api/workspaces/${ws}/projects`, { name }),
};
