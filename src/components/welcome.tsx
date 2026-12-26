"use client";
// Logged-out page: what Genie does, plus log in / sign up.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ProfileFields, readFields } from "./profile-fields";
import { api } from "./types";

const DEMOS = [
  { email: "asha@twiggy.demo", label: "Asha", note: "Vegetarian, no peanuts, Bengaluru" },
  { email: "kabir@twiggy.demo", label: "Kabir", note: "Non-veg, no shellfish, Mumbai" },
];

export function Welcome() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function go(action: "login" | "signup", body: object) {
    setBusy(true);
    setError("");
    try {
      await api(`/api/auth/${action}`, "POST", body);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const login = { email: form.get("email"), password: form.get("password") };
    void go(mode, mode === "login" ? login : { ...login, name: form.get("name"), ...readFields(form) });
  }

  return (
    <main className="mx-auto grid min-h-full max-w-5xl content-center gap-10 px-5 py-10 md:grid-cols-[1.1fr_1fr] md:gap-16">
      <section className="self-center">
        <p className="font-display text-xl font-bold text-leaf">Twiggy</p>
        <h1 className="mt-6 max-w-md font-display text-4xl leading-[1.08] font-bold text-balance md:text-5xl">
          Tell Genie what you feel like eating
        </h1>
        <p className="mt-6 w-fit max-w-sm rounded-2xl rounded-bl-sm bg-sprout px-4 py-3 text-lg">
          Something spicy under ₹300, here in 30 minutes. No peanuts, I&apos;m vegetarian.
        </p>
        <p className="mt-6 max-w-md text-soft">
          Genie searches 120 restaurants in six cities, leaves out anything your diet or allergies rule out, and orders only after you say yes.
        </p>
      </section>

      <section className="self-center rounded-2xl border border-line bg-card p-5 md:p-6">
        <h2 className="font-display text-xl font-bold">{mode === "login" ? "Log in" : "Create your account"}</h2>
        <form onSubmit={submit} className="mt-4 space-y-4">
          {mode === "signup" && (
            <label className="block text-sm font-medium">
              Name
              <input name="name" required maxLength={80} autoComplete="name" className="field" />
            </label>
          )}
          <label className="block text-sm font-medium">
            Email
            <input name="email" type="email" required autoComplete="email" className="field" />
          </label>
          <label className="block text-sm font-medium">
            Password
            <input
              name="password"
              type="password"
              required
              minLength={8}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              className="field"
            />
          </label>
          {mode === "signup" && <ProfileFields />}
          {error && (
            <p role="alert" className="text-sm font-medium text-chilli">
              {error}
            </p>
          )}
          <button className="btn w-full" disabled={busy}>
            {busy ? "One moment..." : mode === "login" ? "Log in" : "Create account"}
          </button>
        </form>
        <button className="mt-3 text-sm font-medium text-leaf underline underline-offset-4" onClick={() => setMode(mode === "login" ? "signup" : "login")}>
          {mode === "login" ? "New here? Create an account" : "Have an account? Log in"}
        </button>

        <div className="mt-6 border-t border-line pt-4">
          <p className="text-sm text-soft">Just looking? Use a demo account:</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {DEMOS.map((d) => (
              <button key={d.email} className="btn-quiet text-left" disabled={busy} onClick={() => go("login", { email: d.email, password: "twiggy-demo-2026" })}>
                <span className="block font-semibold">{d.label}</span>
                <span className="text-soft">{d.note}</span>
              </button>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
