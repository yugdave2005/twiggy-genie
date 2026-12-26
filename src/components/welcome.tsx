"use client";
// Logged-out page: the 3D dish stage, plus log in / sign up.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ProfileFields, readFields } from "./profile-fields";
import { DISHES } from "./stage/dishes";
import { DishStage } from "./stage/dish-stage";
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
  const [color, setColor] = useState(DISHES[0].bg);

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
    <main className="min-h-dvh transition-colors duration-700 lg:grid lg:h-dvh lg:grid-cols-[1fr_27rem]" style={{ backgroundColor: color }}>
      <DishStage
        dishes={DISHES}
        onChange={(d) => setColor(d.bg)}
        className="stage h-[88dvh] lg:h-dvh"
        heading={
          <p className="p-5 font-display text-2xl font-bold md:p-8">Twiggy Genie</p>
        }
        action={() => (
          <a href="#start" className="shrink-0 rounded-full bg-white px-6 py-3.5 font-semibold text-ink transition-colors hover:bg-ink hover:text-white lg:hidden">
            Order this
          </a>
        )}
      />

      <section id="start" className="rounded-t-3xl bg-card p-6 lg:flex lg:flex-col lg:justify-center lg:overflow-y-auto lg:rounded-none lg:p-10">
        <h1 className="font-display text-4xl leading-[1.02] font-bold text-balance">Say what you feel like eating</h1>
        <p className="mt-3 mb-8 text-soft">Genie finds it, checks it against your diet and allergies, and orders only when you say yes.</p>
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
