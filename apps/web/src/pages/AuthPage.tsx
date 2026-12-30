import { PRODUCT_NAME } from "@crewline/shared";
import { useState, type FormEvent } from "react";
import { authClient } from "../lib/auth";

export default function AuthPage() {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    // After verifying, come back to wherever the user was headed (e.g. an invite link).
    const next = new URLSearchParams(window.location.search).get("next") ?? "/";
    const callbackURL = window.location.origin + (next.startsWith("/") ? next : "/");
    if (mode === "signup") {
      const { error } = await authClient.signUp.email({ name, email, password, callbackURL });
      if (error) setError(error.message ?? "Something went wrong");
      else setSentTo(email);
    } else {
      const { error } = await authClient.signIn.email({ email, password, callbackURL });
      if (error?.status === 403) setError("Verify your email first. We sent you a link when you signed up.");
      else if (error) setError(error.message ?? "Something went wrong");
    }
    setBusy(false);
  }

  if (sentTo) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <div className="card w-full max-w-sm space-y-2 text-sm">
          <h1 className="text-lg font-semibold">Check your email</h1>
          <p>We sent a verification link to <b>{sentTo}</b>. Open it to finish signing up.</p>
          {import.meta.env.DEV && (
            <p className="rounded bg-amber-50 p-2 text-amber-900 dark:bg-amber-950 dark:text-amber-200">
              Local dev: emails aren't sent yet. Copy the link from the terminal running <code>npm run dev</code>.
            </p>
          )}
          <button className="text-indigo-600 hover:underline" onClick={() => { setSentTo(null); setMode("signin"); }}>
            Back to sign in
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <h1 className="mb-1 text-2xl font-semibold">{PRODUCT_NAME}</h1>
        <p className="mb-6 text-sm text-slate-500">Project management for your whole company, one flat price.</p>
        <form onSubmit={submit} className="card space-y-3">
          {mode === "signup" && (
            <input className="input" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} required />
          )}
          <input className="input" type="email" placeholder="Work email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <input
            className="input"
            type="password"
            placeholder="Password (8+ characters)"
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button className="btn w-full" disabled={busy}>
            {mode === "signup" ? "Create account" : "Sign in"}
          </button>
        </form>
        <button
          className="mt-4 text-sm text-indigo-600 hover:underline"
          onClick={() => setMode(mode === "signup" ? "signin" : "signup")}
        >
          {mode === "signup" ? "Already have an account? Sign in" : "New here? Create an account"}
        </button>
      </div>
    </div>
  );
}
