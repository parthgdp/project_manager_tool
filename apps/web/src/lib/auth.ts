import { createAuthClient } from "better-auth/react";

// The Vite dev server proxies /api to the API, so auth cookies stay first-party.
export const authClient = createAuthClient({ baseURL: window.location.origin });
