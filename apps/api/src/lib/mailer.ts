export type Email = { to: string; subject: string; text: string };
export interface Mailer {
  send(email: Email): Promise<void>;
}

/** Dev mailer: prints emails (with their links) to the API console. Resend replaces this in week 5. */
export const consoleMailer: Mailer = {
  async send(e) {
    console.log(`\n=== EMAIL to ${e.to}: ${e.subject}\n${e.text}\n===\n`);
  },
};

/** Test mailer: keeps emails in memory. */
export function memoryMailer() {
  const outbox: Email[] = [];
  return { outbox, async send(e: Email) { outbox.push(e); } } satisfies Mailer & { outbox: Email[] };
}
