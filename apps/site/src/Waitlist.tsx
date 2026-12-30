import { useCallback, useState, type FormEvent } from "react";
import { companySizes, type WaitlistInput } from "@crewline/shared";
import { Turnstile, turnstileEnabled } from "./Turnstile";

/** Where this visitor came from: ?utm_source=… or the referring site. */
function trafficSource(): string | undefined {
  const utm = new URLSearchParams(window.location.search).get("utm_source");
  if (utm) return utm.slice(0, 120);
  try {
    const ref = document.referrer ? new URL(document.referrer).hostname : "";
    return ref && ref !== window.location.hostname ? ref.slice(0, 120) : undefined;
  } catch {
    return undefined;
  }
}

const CALL_LINK = import.meta.env.VITE_CALL_LINK as string | undefined;

export function Waitlist() {
  const [email, setEmail] = useState("");
  const [companySize, setCompanySize] = useState<string>("");
  const [currentTool, setCurrentTool] = useState("");
  const [token, setToken] = useState<string | undefined>();
  const [resetKey, setResetKey] = useState(0);
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [error, setError] = useState("");
  const onToken = useCallback((t: string | undefined) => setToken(t), []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setState("sending");
    const body: WaitlistInput = {
      email,
      companySize: (companySize || undefined) as WaitlistInput["companySize"],
      currentTool: currentTool || undefined,
      source: trafficSource(),
      turnstileToken: token,
    };
    try {
      const res = await fetch("/api/public/waitlist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(res.status === 429 ? "Too many tries. Please wait a minute." : data?.error ?? "Something went wrong");
      }
      setState("done");
    } catch (err) {
      setError((err as Error).message);
      setState("error");
      setResetKey((k) => k + 1);
    }
  }

  if (state === "done") {
    return (
      <div className="card text-center">
        <div className="text-2xl font-bold">You're on the list 🎉</div>
        <p className="mx-auto mt-2 max-w-md text-slate-600 dark:text-slate-400">
          We'll email you when early access opens. The first 100 companies get founder pricing: 40% off for life.
        </p>
        {CALL_LINK && (
          <div className="mt-5">
            <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">
              Want to shape what we build (and skip the line)? Grab 20 minutes with the founder.
            </p>
            <a className="btn" href={CALL_LINK} target="_blank" rel="noreferrer">Book a 20-min call</a>
          </div>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="card space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="sm:col-span-2">
          <span className="mb-1 block text-sm font-medium">Work email</span>
          <input className="input" type="email" required placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          <span className="mb-1 block text-sm font-medium">Company size <span className="font-normal text-slate-500">(optional)</span></span>
          <select className="input" value={companySize} onChange={(e) => setCompanySize(e.target.value)}>
            <option value="">Choose…</option>
            {companySizes.map((s) => <option key={s} value={s}>{s} people</option>)}
          </select>
        </label>
        <label>
          <span className="mb-1 block text-sm font-medium">What do you use today? <span className="font-normal text-slate-500">(optional)</span></span>
          <input className="input" list="tools" maxLength={60} placeholder="Asana, Trello, spreadsheets…" value={currentTool} onChange={(e) => setCurrentTool(e.target.value)} />
          <datalist id="tools">
            {["Asana", "monday.com", "ClickUp", "Trello", "Basecamp", "Jira", "Notion", "Spreadsheets", "Nothing yet"].map((t) => <option key={t} value={t} />)}
          </datalist>
        </label>
      </div>
      <Turnstile onToken={onToken} resetKey={resetKey} />
      {state === "error" && <p className="text-sm text-red-600">{error}</p>}
      <button className="btn w-full" disabled={state === "sending" || (turnstileEnabled && !token)}>
        {state === "sending" ? "Joining…" : "Join the waitlist"}
      </button>
      <p className="text-center text-xs text-slate-500">No spam. We'll only email you about early access. Unsubscribe anytime.</p>
    </form>
  );
}
