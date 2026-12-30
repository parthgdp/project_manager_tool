import { ourPlans, PRODUCT_NAME } from "@crewline/shared";
import { Calculator } from "./Calculator";
import { Waitlist } from "./Waitlist";

const CONTACT_EMAIL = (import.meta.env.VITE_CONTACT_EMAIL as string | undefined) ?? "";

export default function App() {
  return (
    <>
      <Nav />
      <main>
        <Hero />
        <Promises />
        <section id="calculator" className="container-x scroll-mt-20 py-20">
          <div className="mb-10 max-w-2xl">
            <p className="eyebrow">Cost calculator</p>
            <h2 className="h2 mt-2">What are you paying for seats?</h2>
            <p className="mt-3 text-lg text-slate-600 dark:text-slate-400">
              Most tools charge for every person, and the bill climbs every time you hire.
              Move the sliders to see your team.
            </p>
          </div>
          <Calculator />
        </section>
        <Pricing />
        <Security />
        <Faq />
        <section id="waitlist" className="scroll-mt-20 bg-slate-50 py-20 dark:bg-slate-900/40">
          <div className="container-x grid items-start gap-10 lg:grid-cols-2">
            <div>
              <p className="eyebrow">Early access</p>
              <h2 className="h2 mt-2">Join the waitlist</h2>
              <p className="mt-3 text-lg text-slate-600 dark:text-slate-400">
                We're opening early access to a small group of companies first. The first 100 get
                <b className="text-slate-900 dark:text-white"> founder pricing: 40% off for life</b>.
              </p>
              <ul className="mt-6 space-y-2 text-slate-700 dark:text-slate-300">
                <li>✓ Free migration from Trello, Asana or spreadsheets</li>
                <li>✓ A direct line to the founder to shape what gets built</li>
                <li>✓ No credit card to join</li>
              </ul>
            </div>
            <Waitlist />
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}

function Nav() {
  return (
    <header className="sticky top-0 z-10 border-b border-slate-200/70 bg-white/80 backdrop-blur dark:border-slate-800/70 dark:bg-slate-950/80">
      <div className="container-x flex h-16 items-center justify-between">
        <a href="#" className="flex items-center gap-2 text-lg font-bold">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-indigo-600 text-sm text-white">{PRODUCT_NAME[0]}</span>
          {PRODUCT_NAME}
        </a>
        <nav className="flex items-center gap-1 text-sm sm:gap-4">
          <a className="hidden px-2 py-1 text-slate-600 hover:text-slate-900 sm:inline dark:text-slate-400 dark:hover:text-white" href="#calculator">Calculator</a>
          <a className="hidden px-2 py-1 text-slate-600 hover:text-slate-900 sm:inline dark:text-slate-400 dark:hover:text-white" href="#pricing">Pricing</a>
          <a className="hidden px-2 py-1 text-slate-600 hover:text-slate-900 sm:inline dark:text-slate-400 dark:hover:text-white" href="#security">Security</a>
          <a className="btn px-4 py-2" href="#waitlist">Join waitlist</a>
        </nav>
      </div>
    </header>
  );
}

function Hero() {
  return (
    <section className="container-x pb-16 pt-16 sm:pt-24">
      <div className="max-w-3xl">
        <p className="inline-flex rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700 dark:border-indigo-900 dark:bg-indigo-950 dark:text-indigo-300">
          Early access opening spring 2027
        </p>
        <h1 className="mt-5 text-4xl font-bold tracking-tight sm:text-6xl">
          Project management for your whole company.{" "}
          <span className="text-indigo-600 dark:text-indigo-400">One flat price.</span>
        </h1>
        <p className="mt-6 text-lg leading-relaxed text-slate-600 sm:text-xl dark:text-slate-400">
          As easy as a Kanban board, with the timelines, dependencies and automations growing teams need.
          No per-seat pricing, free access for everyone who just needs to look, and your data never leaves your company.
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <a className="btn px-6 py-3 text-base" href="#waitlist">Get early access</a>
          <a className="btn-outline px-6 py-3 text-base" href="#calculator">See what you'd save</a>
        </div>
        <p className="mt-4 text-sm text-slate-500">Built for teams of 10–150 people.</p>
      </div>
    </section>
  );
}

const promises = [
  {
    title: "Simple from day one",
    body: "List, board, calendar and timeline views your team understands without training. No 40-option menus.",
    icon: "◎",
  },
  {
    title: "The planning tools you need",
    body: "Gantt timelines, task dependencies, recurring work and if-this-then-that automations, included in every paid plan.",
    icon: "▤",
  },
  {
    title: "Flat price, free viewers",
    body: "One monthly price for your team, not per person. Leadership, sales and finance can follow along for free.",
    icon: "$",
  },
  {
    title: "Your data stays inside your company",
    body: "No public links, no external guests. Only people with your company email can get in, and every access is logged.",
    icon: "◈",
  },
];

function Promises() {
  return (
    <section className="border-y border-slate-200 bg-slate-50 py-16 dark:border-slate-800 dark:bg-slate-900/40">
      <div className="container-x grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {promises.map((p) => (
          <div key={p.title}>
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-600/10 text-lg font-bold text-indigo-700 dark:text-indigo-300">
              {p.icon}
            </div>
            <h3 className="mt-4 font-semibold">{p.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{p.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

const planFeatures: Record<string, string[]> = {
  Free: ["Up to 5 editors", "3 active projects", "All views", "Unlimited free viewers"],
  Starter: ["Up to 15 editors", "Unlimited projects", "Timeline + dependencies", "Unlimited free viewers"],
  Team: ["Up to 50 editors", "Importers + free migration", "Automations & recurring tasks", "Priority support"],
  Business: ["Up to 150 editors", "Portfolio & workload views", "Audit log", "SSO (coming)"],
};

function Pricing() {
  return (
    <section id="pricing" className="container-x scroll-mt-20 py-20">
      <div className="mb-10 max-w-2xl">
        <p className="eyebrow">Pricing</p>
        <h2 className="h2 mt-2">One price for the whole team</h2>
        <p className="mt-3 text-lg text-slate-600 dark:text-slate-400">
          Pay by team size, not per person. Viewers are always free. Prices billed annually; monthly billing available.
        </p>
      </div>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {ourPlans.map((p) => {
          const featured = p.plan === "Team";
          return (
            <div key={p.plan} className={`card relative flex flex-col ${featured ? "border-indigo-500 ring-2 ring-indigo-500/20" : ""}`}>
              {featured && (
                <span className="absolute -top-3 left-6 rounded-full bg-indigo-600 px-3 py-0.5 text-xs font-semibold text-white">Most popular</span>
              )}
              <h3 className="font-semibold">{p.plan}</h3>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="text-4xl font-bold">${p.annualMonthly}</span>
                <span className="text-sm text-slate-500">/month</span>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {p.annualMonthly === 0 ? "Free forever" : `billed annually · $${p.monthly} month-to-month`}
              </p>
              <ul className="mt-5 flex-1 space-y-2 text-sm text-slate-700 dark:text-slate-300">
                {planFeatures[p.plan]?.map((f) => <li key={f}>✓ {f}</li>)}
              </ul>
              <a className={`${featured ? "btn" : "btn-outline"} mt-6 w-full`} href="#waitlist">Join waitlist</a>
            </div>
          );
        })}
      </div>
    </section>
  );
}

const securityPoints = [
  ["Company-only access", "Verify your email domain and only people at your company can join. Inviting outside addresses is blocked."],
  ["Isolated at the database level", "Each company's data is separated by the database itself, not just by application code."],
  ["Nothing public", "No public share links, no external guests, no embeds. Exports are admin-only."],
  ["Full audit trail", "Sign-ins, failed sign-ins, permission changes and blocked attempts are recorded in an append-only log."],
  ["Instant offboarding", "Remove someone and they're signed out of every device immediately."],
  ["Viewer, Member, Admin", "Read-only by default for viewers; private workspaces for sensitive projects."],
];

function Security() {
  return (
    <section id="security" className="scroll-mt-20 bg-slate-900 py-20 text-white dark:bg-slate-900/60">
      <div className="container-x">
        <div className="mb-10 max-w-2xl">
          <p className="text-sm font-semibold uppercase tracking-wide text-indigo-300">Security</p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Built so your data can't leak out</h2>
          <p className="mt-3 text-lg text-slate-300">
            Client work, budgets and HR plans belong inside your company. We designed for that first.
          </p>
        </div>
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {securityPoints.map(([t, b]) => (
            <div key={t} className="rounded-2xl border border-white/10 bg-white/5 p-6">
              <h3 className="font-semibold">{t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">{b}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

const faqs = [
  ["What does “flat price” mean?", "You pay one monthly price based on how many people create and edit work (up to 15, 50 or 150), not a price per person. Viewers never count."],
  ["Who counts as a viewer?", "Anyone at your company who only needs to see projects: leadership checking progress, sales checking delivery dates, finance checking budgets. Viewers are free on every plan."],
  ["Can we invite clients or freelancers?", "Not as external guests. Access is limited to your company on purpose, so client data can't be shared by accident."],
  ["How hard is it to switch?", "We'll import from Trello, Asana or a spreadsheet, and during early access we'll do the migration for you."],
  ["When can we start?", "Early access opens in spring 2027, starting with a small group from the waitlist. Join now to be first and lock in founder pricing."],
  ["Is there a free plan?", "Yes: up to 5 editors and 3 active projects, free forever, with unlimited viewers."],
];

function Faq() {
  return (
    <section className="container-x py-20">
      <h2 className="h2 mb-8">Questions</h2>
      <div className="grid gap-x-10 gap-y-2 lg:grid-cols-2">
        {faqs.map(([q, a]) => (
          <details key={q} className="group border-b border-slate-200 py-4 dark:border-slate-800">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
              {q}
              <span className="text-slate-400 transition group-open:rotate-45">+</span>
            </summary>
            <p className="mt-2 text-slate-600 dark:text-slate-400">{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-slate-200 py-10 text-sm text-slate-500 dark:border-slate-800">
      <div className="container-x flex flex-col justify-between gap-4 sm:flex-row">
        <span>© {new Date().getFullYear()} {PRODUCT_NAME}</span>
        {CONTACT_EMAIL && <a className="hover:text-slate-700 dark:hover:text-slate-300" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>}
      </div>
    </footer>
  );
}
