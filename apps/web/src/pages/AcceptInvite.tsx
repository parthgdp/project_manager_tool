import { useEffect, useRef } from "react";
import { useNavigate, useParams } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { Centered, SignOut } from "../App";

export default function AcceptInvite() {
  const { token } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const accept = useMutation({
    mutationFn: () => api.acceptInvite(token!),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["me"] });
      navigate("/", { replace: true });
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
    <Centered>
      {accept.isError ? (
        <>
          <p className="text-red-600">{accept.error.message}</p>
          <SignOut />
        </>
      ) : (
        <p className="text-slate-500">Joining organization…</p>
      )}
    </Centered>
  );
}
