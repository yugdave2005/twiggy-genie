"use client";
// Profile page: food preferences, delivery address, and a personal token for other AI assistants.
import Link from "next/link";
import { useState } from "react";
import { ProfileFields, readFields } from "./profile-fields";
import { api, type Profile } from "./types";

export function ProfileForm({ initial }: { initial: Profile }) {
  const [message, setMessage] = useState("");
  const [token, setToken] = useState("");
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(null);
  const isDefault = initial.address.line.includes("default delivery point");

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const line = String(form.get("line")).trim();
    const fields = readFields(form);
    const old = initial.address;
    // Keep the saved pin unless the user picked a new one or moved to another city.
    const pin = point ?? (!isDefault && fields.city === initial.city ? { lat: old.lat, lng: old.lng } : {});
    try {
      await api("/api/v1/profile", "PUT", { name: form.get("name"), ...fields, ...(line ? { address: { line, ...pin } } : {}) });
      setMessage("Saved. Genie will use this from your next message.");
    } catch (err) {
      setMessage((err as Error).message);
    }
  }

  function locate() {
    if (!navigator.geolocation) return setMessage("This browser can't share its location.");
    navigator.geolocation.getCurrentPosition(
      (p) => setPoint({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => setMessage("Could not get your location. We'll use the city centre for delivery times."),
    );
  }

  const config = JSON.stringify(
    { mcpServers: { twiggy: { url: `${typeof location === "undefined" ? "" : location.origin}/mcp`, headers: { Authorization: `Bearer ${token}` } } } },
    null,
    2,
  );

  return (
    <main className="mx-auto max-w-xl space-y-6 px-5 py-8">
      <Link href="/" className="inline-block text-sm font-medium text-leaf underline underline-offset-4">
        Back to Genie
      </Link>
      <form onSubmit={save} className="space-y-4 rounded-2xl border border-line bg-card p-5">
        <h1 className="font-display text-2xl font-bold">Your profile</h1>
        <label className="block text-sm font-medium">
          Name
          <input name="name" maxLength={80} defaultValue={initial.name} className="field" />
        </label>
        <ProfileFields initial={initial} />
        <label className="block text-sm font-medium">
          Delivery address
          <input name="line" maxLength={200} defaultValue={isDefault ? "" : initial.address.line} placeholder="Flat, street, area" className="field" />
        </label>
        <button type="button" className="btn-quiet" onClick={locate}>
          {point ? "Location added" : "Use my location for delivery times"}
        </button>
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn">Save profile</button>
          <p role="status" className="text-sm text-soft">
            {message}
          </p>
        </div>
      </form>

      <section className="space-y-3 rounded-2xl border border-line bg-card p-5">
        <h2 className="font-display text-xl font-bold">Order from Claude, Cursor and others</h2>
        <p className="text-sm text-soft">Create a personal token and add Twiggy as an MCP server. Anyone with the token can order as you, so keep it private.</p>
        {token ? (
          <>
            <pre className="overflow-x-auto rounded-lg bg-ink p-3 text-xs text-white">{config}</pre>
            <p className="text-sm text-soft">Copy it now. It won&apos;t be shown again, and it lasts 60 days.</p>
          </>
        ) : (
          <button className="btn-quiet" onClick={async () => setToken((await api<{ token: string }>("/api/v1/tokens", "POST")).token)}>
            Create token
          </button>
        )}
      </section>
    </main>
  );
}
