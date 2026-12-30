import { useEffect, useRef } from "react";

const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined;

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: { sitekey: string; callback: (t: string) => void; "expired-callback": () => void }) => string;
      reset: (id: string) => void;
    };
  }
}

/** Cloudflare Turnstile bot check. Renders nothing when no site key is configured (local dev). */
export function Turnstile({ onToken, resetKey }: { onToken: (t: string | undefined) => void; resetKey: number }) {
  const el = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);

  useEffect(() => {
    if (!SITE_KEY || !el.current) return;
    const render = () => {
      if (!window.turnstile || !el.current || widget.current) return;
      widget.current = window.turnstile.render(el.current, {
        sitekey: SITE_KEY,
        callback: (t) => onToken(t),
        "expired-callback": () => onToken(undefined),
      });
    };
    if (window.turnstile) render();
    else {
      const s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.async = true;
      s.onload = render;
      document.head.appendChild(s);
    }
  }, [onToken]);

  useEffect(() => {
    if (resetKey && widget.current && window.turnstile) window.turnstile.reset(widget.current);
  }, [resetKey]);

  return SITE_KEY ? <div ref={el} className="min-h-[65px]" /> : null;
}

export const turnstileEnabled = Boolean(SITE_KEY);
