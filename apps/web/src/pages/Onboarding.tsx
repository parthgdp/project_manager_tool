import { PRODUCT_NAME } from "@crewline/shared";
import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { MeDto } from "@crewline/shared";
import { api } from "../lib/api";
import { Centered, SignOut } from "../App";

export default function Onboarding({ me }: { me: MeDto }) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["me"] });
  const [name, setName] = useState("");
  const create = useMutation({ mutationFn: api.createOrg, onSuccess: refresh });
  const join = useMutation({ mutationFn: api.requestToJoin, onSuccess: refresh });

  if (me.pendingJoinRequest) {
    return (
      <Centered>
        <h1 className="text-lg font-semibold">
          {me.pendingJoinRequest.status === "pending" ? "Waiting for approval" : "Request declined"}
        </h1>
        <p>
          {me.pendingJoinRequest.status === "pending"
            ? `An admin at ${me.pendingJoinRequest.orgName} needs to approve your request. Refresh this page once they have.`
            : `An admin at ${me.pendingJoinRequest.orgName} declined your request. Contact them directly.`}
        </p>
        <SignOut />
      </Centered>
    );
  }

  if (me.joinableOrg) {
    return (
      <Centered>
        <h1 className="text-lg font-semibold">Join {me.joinableOrg.name}</h1>
        <p>{me.joinableOrg.name} uses {PRODUCT_NAME} for your email domain. Ask an admin to let you in.</p>
        {join.isError && <p className="text-red-600">{join.error.message}</p>}
        <button className="btn w-full" disabled={join.isPending} onClick={() => join.mutate()}>
          Request to join
        </button>
        <SignOut />
      </Centered>
    );
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    create.mutate(name);
  }

  return (
    <Centered>
      <form onSubmit={submit} className="space-y-3">
        <h1 className="text-lg font-semibold">Set up your company</h1>
        <p className="text-slate-500">
          Everyone you add will be part of this organization. Nobody outside it can see your data.
          If a coworker sent you an invite link, open that link instead.
        </p>
        <input className="input" placeholder="Company name" value={name} onChange={(e) => setName(e.target.value)} required />
        {create.isError && <p className="text-red-600">{create.error.message}</p>}
        <button className="btn w-full" disabled={create.isPending}>Create organization</button>
      </form>
      <SignOut />
    </Centered>
  );
}
