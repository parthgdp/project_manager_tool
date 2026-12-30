import { resolveTxt } from "node:dns/promises";

export type TxtResolver = (domain: string) => Promise<string[]>;

export const dnsTxtResolver: TxtResolver = async (domain) => {
  try {
    return (await resolveTxt(domain)).map((parts) => parts.join(""));
  } catch {
    return [];
  }
};

export const txtRecordFor = (token: string) => `crewline-verification=${token}`;
