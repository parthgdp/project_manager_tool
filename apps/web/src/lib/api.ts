import type {
  CreateInviteInput,
  InviteDto,
  MemberDto,
  WorkspaceDto,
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
export type Me = { user: { id: string; name: string; email: string }; workspaces: WorkspaceDto[] };

export const api = {
  me: () => request<Me>("GET", "/api/me"),
  createWorkspace: (name: string) => request<WorkspaceDto>("POST", "/api/workspaces", { name }),
  members: (ws: string) => request<MemberDto[]>("GET", `/api/workspaces/${ws}/members`),
  invite: (ws: string, input: CreateInviteInput) =>
    request<InviteDto>("POST", `/api/workspaces/${ws}/invites`, input),
  acceptInvite: (token: string) => request<{ workspaceId: string }>("POST", `/api/invites/${token}/accept`, {}),
  projects: (ws: string) => request<Project[]>("GET", `/api/workspaces/${ws}/projects`),
  createProject: (ws: string, name: string) => request<Project>("POST", `/api/workspaces/${ws}/projects`, { name }),
};
