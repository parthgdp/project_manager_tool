import { useEffect, useRef } from "react";
import { useNavigate, useParams } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";

export default function AcceptInvite() {
  const { token } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const accept = useMutation({
    mutationFn: () => api.acceptInvite(token!),
    onSuccess: async ({ workspaceId }) => {
      await qc.invalidateQueries({ queryKey: ["me"] });
      navigate(`/w/${workspaceId}`, { replace: true });
    },
  });
  const started = useRef(false);
  useEffect(() => {
    if (!started.current) {
      started.current = true;
      accept.mutate();
    }
  }, [accept]);

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="card max-w-sm text-sm">
        {accept.isError ? (
          <p className="text-red-600">{accept.error.message}</p>
        ) : (
          <p className="text-slate-500">Joining workspace…</p>
        )}
      </div>
    </div>
  );
}
