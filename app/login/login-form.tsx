"use client";

import * as React from "react";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Eye, EyeOff, Loader2, LogIn, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { loginAction } from "@/lib/actions/auth";
import { initialActionState } from "@/lib/actions/types";

function SubmitButton() {
  const { pending } = useFormStatus();

  return (
    <Button
      type="submit"
      variant="accent"
      size="lg"
      className="w-full"
      disabled={pending}
    >
      {pending ? (
        <>
          <Loader2 aria-hidden="true" className="animate-spin" />
          Signing in…
        </>
      ) : (
        <>
          <LogIn aria-hidden="true" />
          Sign in
        </>
      )}
    </Button>
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;

  return (
    <p className="mt-1.5 text-xs text-destructive" role="alert">
      {message}
    </p>
  );
}

export function LoginForm({ nextPath }: { nextPath: string }) {
  const [state, formAction] = useActionState(loginAction, initialActionState);
  const [showPassword, setShowPassword] = React.useState(false);
  const emailRef = React.useRef<HTMLInputElement>(null);
  const passwordRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!state.fieldErrors) return;

    if (state.fieldErrors.email) {
      emailRef.current?.focus();
    } else if (state.fieldErrors.password) {
      passwordRef.current?.focus();
    }
  }, [state.fieldErrors]);

  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-sidebar px-10 py-10 text-sidebar-foreground lg:flex xl:px-14">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{
            background:
              "radial-gradient(520px circle at 12% 8%, rgba(37,99,235,0.28), transparent 62%), radial-gradient(460px circle at 92% 92%, rgba(127,169,255,0.16), transparent 60%)",
          }}
        />
        <div className="relative">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-lg bg-white/[0.07] ring-1 ring-white/10 ring-inset">
              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
                className="size-5"
                fill="none"
              >
                <path
                  d="M5.5 18.5 12 5.5l6.5 13"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="text-white"
                />
                <path
                  d="M9 14h6"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  className="text-[#7fa9ff]"
                />
              </svg>
            </span>
            <span className="flex flex-col">
              <span className="text-[15px] leading-5 font-semibold tracking-[-0.01em] text-white">
                ArthoVista
              </span>
              <span className="text-[10.5px] leading-4 font-medium text-sidebar-muted">
                Cloud dialer · Sales operations
              </span>
            </span>
          </div>

          <h1 className="mt-16 max-w-md text-[34px] leading-[1.15] font-semibold tracking-[-0.03em] text-white">
            Every conversation, one clear operating view.
          </h1>
          <p className="mt-4 max-w-sm text-sm leading-6 text-sidebar-muted">
            Sign in to manage your team, keep agent availability accurate and
            reach the next customer with context.
          </p>

          <ul className="mt-10 space-y-3.5 text-[13px] text-sidebar-muted">
            {[
              "Role-based access for admins, managers and agents",
              "One team per agent, with manager oversight",
              "Database-backed presence and audit history",
            ].map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <ShieldCheck
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-[#7fa9ff]"
                />
                {item}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-[11px] leading-5 text-sidebar-muted/80">
          ArthoVista Cloud Dialer · Stage 2 · Authentication and team operations
        </p>
      </aside>

      <main className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-[400px]">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <span className="grid size-10 place-items-center rounded-lg bg-sidebar ring-1 ring-border">
              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
                className="size-5"
                fill="none"
              >
                <path
                  d="M5.5 18.5 12 5.5l6.5 13"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="text-white"
                />
                <path
                  d="M9 14h6"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  className="text-[#7fa9ff]"
                />
              </svg>
            </span>
            <span className="flex flex-col">
              <span className="text-[15px] leading-5 font-semibold text-foreground">
                ArthoVista
              </span>
              <span className="text-[11px] leading-4 text-muted-foreground">
                Cloud dialer
              </span>
            </span>
          </div>

          <div className="rounded-xl border border-border bg-surface p-6 shadow-panel sm:p-8">
            <h2 className="text-[22px] leading-7 font-semibold tracking-[-0.02em] text-foreground">
              Sign in
            </h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              Use the work email and password given to you by your administrator.
            </p>

            {state.status === "error" && state.message ? (
              <div
                role="alert"
                className="mt-5 rounded-lg border border-destructive/20 bg-destructive/10 px-3.5 py-2.5 text-[13px] leading-5 text-destructive"
              >
                {state.message}
              </div>
            ) : null}

            <form action={formAction} className="mt-6 space-y-4" noValidate>
              <input type="hidden" name="next" value={nextPath} />

              <div>
                <label
                  htmlFor="email"
                  className="mb-1.5 block text-[13px] font-medium text-foreground"
                >
                  Email
                </label>
                <Input
                  ref={emailRef}
                  id="email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="username"
                  placeholder="you@arthovista.test"
                  required
                  aria-invalid={Boolean(state.fieldErrors?.email)}
                  aria-describedby={
                    state.fieldErrors?.email ? "email-error" : undefined
                  }
                  className="h-10"
                />
                <div id="email-error">
                  <FieldError message={state.fieldErrors?.email} />
                </div>
              </div>

              <div>
                <label
                  htmlFor="password"
                  className="mb-1.5 block text-[13px] font-medium text-foreground"
                >
                  Password
                </label>
                <div className="relative">
                  <Input
                    ref={passwordRef}
                    id="password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    placeholder="Your password"
                    required
                    aria-invalid={Boolean(state.fieldErrors?.password)}
                    aria-describedby={
                      state.fieldErrors?.password ? "password-error" : undefined
                    }
                    className="h-10 pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((value) => !value)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    className="absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
                  >
                    {showPassword ? (
                      <EyeOff aria-hidden="true" className="size-4" />
                    ) : (
                      <Eye aria-hidden="true" className="size-4" />
                    )}
                  </button>
                </div>
                <div id="password-error">
                  <FieldError message={state.fieldErrors?.password} />
                </div>
              </div>

              <SubmitButton />

              <p className="text-center text-[11px] leading-5 text-muted-foreground">
                Sessions last 7 days. Signing in from a new device keeps the five
                most recent sessions.
              </p>
            </form>
          </div>

          <p className="mt-6 text-center text-[11px] leading-5 text-muted-foreground">
            Access is limited to authorised ArthoVista staff. Sign-in attempts are
            rate limited and recorded.
          </p>
        </div>
      </main>
    </div>
  );
}
