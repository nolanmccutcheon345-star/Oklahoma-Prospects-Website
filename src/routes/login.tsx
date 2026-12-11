import { CLUB } from "@/lib/club";
import {pageHead} from "@/lib/seo";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import {
  GROK_PROVIDERS,
  authClient,
  authEnabled,
  signIn,
} from "@/lib/auth/client";
import { Button } from "@/components/ui/button";
import { PageHero } from "@/components/page-hero";

import { emailAuthCallback, safeNext } from "@/lib/auth/redirect";
import { HEARD_ABOUT_OPTIONS, rememberHeardAbout } from "@/lib/acquisition";

type LoginSearch = { next?: string; token?: string };

export const Route = createFileRoute("/login")({head:()=>pageHead("/login","Sign In",`Sign in to your ${CLUB.name} account.`,true),
  validateSearch: (search: Record<string, unknown>): LoginSearch => ({
    next: safeNext(search.next),
    token: typeof search.token === "string" ? search.token.slice(0,1000) : undefined,
  }),
  component: Login,
});

function persistSessionToken(token: string | null | undefined) {
  if (!token || window.self === window.top) return;
  try {
    sessionStorage.setItem("grok-auth.bearer-token", token);
  } catch {
    /* ignore */
  }
}

async function emailAuth(
  mode: "in" | "up",
  payload: { email: string; password: string; name?: string; callbackURL?: string },
) {
  const path =
    mode === "up" ? "/api/auth/sign-up/email" : "/api/auth/sign-in/email";
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    credentials: "include",
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    twoFactorRedirect?: boolean;
    message?: string;
    token?: string;
    user?: { id: string };
  };
  const headerToken = res.headers.get("set-auth-token");
  persistSessionToken(headerToken || data.token);
  if (!res.ok) {
    throw new Error(data.message ?? "Could not sign in.");
  }
  return data;
}

function Login() {
  const { next, token } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [resetToken, setResetToken] = useState(token);
  const dest = next || "/account";
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [heardAbout, setHeardAbout] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function onEmail(event: React.FormEvent) {
    event.preventDefault();
    if(busy)return;
    setError("");setNotice("");
    setBusy(true);
    try {
      const payload = {
        email: email.trim(),
        password,
        callbackURL: emailAuthCallback(dest),
        ...(mode === "up" ? { name } : {}),
      };
      if (resetToken) {
        const result = await authClient.resetPassword({ token: resetToken, newPassword: password });
        if (result.error) throw new Error(result.error.message);
        setResetToken(undefined);
        setPassword("");
        setMode("in");
        await navigate({ search: { next: dest }, replace: true });
        setNotice("Password saved. Sign in using your email and new password.");
        setBusy(false);
        return;
      }
      if (mode === "up" && heardAbout) {
        // Optional answer stays in this browser until the verified account's first visit.
        try { rememberHeardAbout(window.localStorage, heardAbout); } catch { /* optional */ }
      }
      const signedIn=await emailAuth(mode, payload);
      setPassword("");
      if(signedIn.twoFactorRedirect){window.location.assign("/two-factor?next="+encodeURIComponent(dest));return;}
      if(mode === "up"){setNotice("Check your email to verify your account before signing in.");setBusy(false);return;}
      try {
        await authClient.getSession();
      } catch {
        /* bearer is set; reload will pick it up */
      }
      window.location.assign(dest);
    } catch (err) {
      setBusy(false);
      setError(err instanceof Error ? err.message : "Could not sign in.");
    }
  }

  return (
    <main id="main">
      <PageHero
        eyebrow={CLUB.name}
        title="Sign in."
        accent="One account."
        copy="Parents, players, coaches, and the front office. Cages, lessons, and teams share this login."
        image="/brand/training.jpg"
        compact
      />
      <div className="mx-auto max-w-md px-5 py-8">
      {notice?<p role="status" className="mb-4 rounded-lg bg-paper-2 p-3">{notice}</p>:null}
      {resetToken ? <p className="mb-4">Choose a new password, then select Save new password. If this link has expired or was already used, return to sign in and request a fresh reset link.</p> : null}
      {!resetToken ? <>
      {authEnabled && GROK_PROVIDERS.length > 0 ? (
        <div className="mt-6 grid gap-2">
          {GROK_PROVIDERS.map((provider) => (
            <Button
              key={provider.providerId}
              type="button"
              variant="outlineDark"
              disabled={busy}
              onClick={async () => {
                setBusy(true); setError("");
                try { await signIn(provider.providerId, { callbackURL: dest }); }
                catch (err) { setError(err instanceof Error ? err.message : "Could not sign in."); setBusy(false); }
              }}
            >
              Continue with {provider.label}
            </Button>
          ))}
        </div>
      ) : null}
      </> : null}
      <form onSubmit={onEmail} className="mt-8 grid gap-3">
        <p className="text-sm font-semibold">{resetToken ? "Reset your password" : "Email and password"}</p>
        {!resetToken && mode === "up" ? (
          <label className="text-sm font-semibold">
            Name
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              className="mt-1.5 block min-h-11 w-full rounded-md border border-line bg-paper-2 px-3"
            />
          </label>
        ) : null}
        {!resetToken && mode === "up" ? (
          <label className="text-sm font-semibold">
            How did you hear about us? <span className="font-normal text-muted">(optional)</span>
            <select
              value={heardAbout}
              onChange={(e) => setHeardAbout(e.target.value)}
              className="mt-1.5 block min-h-11 w-full rounded-md border border-line bg-paper-2 px-3"
            >
              <option value="">Choose one (optional)</option>
              {HEARD_ABOUT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {!resetToken ? <label className="text-sm font-semibold">
          Email
          <input
            required
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "login-error" : undefined}
            className="mt-1.5 block min-h-11 w-full rounded-md border border-line bg-paper-2 px-3"
          />
        </label> : null}
        <label className="text-sm font-semibold">
          {resetToken ? "New password" : "Password"}
          <input
            required
            type="password"
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={resetToken || mode === "up" ? "new-password" : "current-password"}
            className="mt-1.5 block min-h-11 w-full rounded-md border border-line bg-paper-2 px-3"
          />
        </label>
        {!resetToken ? (
          <button
            type="button"
            className="min-h-11 text-left text-sm font-semibold text-maroon underline"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                const result = await authClient.requestPasswordReset({
                  email,
                  redirectTo: window.location.origin + "/login",
                });
                if (result.error) throw new Error(result.error.message);
                setNotice("If this email has an account, a reset link has been sent.");
              } catch (e) {
                setError(e instanceof Error ? e.message : "Could not request password reset.");
              } finally {
                setBusy(false);
              }
            }}
          >
            Forgot password?
          </button>
        ) : null}
        {error ? (
          <p id="login-error" className="text-sm text-maroon" role="alert">
            {error}
          </p>
        ) : null}
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {busy ? (resetToken ? "Saving password…" : "Please wait…") : resetToken ? "Save new password" : mode === "up" ? "Create account" : "Sign in"}
        </Button>
        {resetToken ? <Link to="/login" search={{ next: dest }} reloadDocument className="min-h-11 text-sm font-semibold text-maroon">Return to sign in</Link> : <button
          type="button"
          className="min-h-11 text-sm font-semibold text-maroon"
          onClick={() => setMode(mode === "up" ? "in" : "up")}
        >
          {mode === "up"
            ? "Already have an account? Sign in"
            : "New here? Create an account"}
        </button>}
      </form>
      <p className="mt-6 text-sm">
        <Link to="/">Back to home</Link>
      </p>
      </div>
    </main>
  );
}
