"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AdminData, api, ApiError } from "./api";
import ParticipantsTab from "./ParticipantsTab";
import HeatmapTab from "./HeatmapTab";
import EventTab from "./EventTab";

type Tab = "participants" | "heatmap" | "event";
const TABS: { id: Tab; label: string }[] = [
  { id: "participants", label: "Participants" },
  { id: "heatmap", label: "Heatmap" },
  { id: "event", label: "Event details" },
];

const MOCK_TOKEN_KEY = "friendsmas-mock-organizer";

let supabase: SupabaseClient | null = null;
async function getSupabase(): Promise<SupabaseClient | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return null;
  if (!supabase) {
    const { createClient } = await import("@supabase/supabase-js");
    supabase = createClient(url, anon, { auth: { persistSession: true, autoRefreshToken: true } });
  }
  return supabase;
}

export default function AdminApp({ mock }: { mock: boolean }) {
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [data, setData] = useState<AdminData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("participants");
  const tokenRef = useRef<string | null>(null);
  tokenRef.current = token;

  // Restore session
  useEffect(() => {
    let unsub: (() => void) | undefined;
    (async () => {
      if (mock) {
        setToken(sessionStorage.getItem(MOCK_TOKEN_KEY));
        setReady(true);
        return;
      }
      const sb = await getSupabase();
      if (!sb) {
        setLoadError("Supabase is not configured (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY).");
        setReady(true);
        return;
      }
      const { data } = await sb.auth.getSession();
      setToken(data.session?.access_token ?? null);
      setReady(true);
      const sub = sb.auth.onAuthStateChange((_e, session) => setToken(session?.access_token ?? null));
      unsub = () => sub.data.subscription.unsubscribe();
    })();
    return () => unsub?.();
  }, [mock]);

  const reload = useCallback(async () => {
    const t = tokenRef.current;
    if (!t) return;
    try {
      setData(await api<AdminData>(t, "/api/admin/data"));
      setLoadError(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setLoadError("This account isn't on the organizer list.");
        setData(null);
      } else setLoadError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    if (token) reload();
    else setData(null);
  }, [token, reload]);

  const signOut = async () => {
    if (mock) sessionStorage.removeItem(MOCK_TOKEN_KEY);
    else await (await getSupabase())?.auth.signOut();
    setToken(null);
    setData(null);
    setLoadError(null);
  };

  if (!ready) return <p className="muted">Loading…</p>;

  if (!token) {
    return (
      <Login
        mock={mock}
        configError={loadError}
        onToken={(t) => {
          if (mock) sessionStorage.setItem(MOCK_TOKEN_KEY, t);
          setToken(t);
        }}
      />
    );
  }

  return (
    <div>
      <div className="spread" style={{ marginBottom: 14 }}>
        <h1 style={{ margin: 0 }}>Organizer</h1>
        <div className="row small">
          <span className="muted">{data?.email}</span>
          <button type="button" className="btn btn-small" onClick={signOut}>
            Sign out
          </button>
        </div>
      </div>

      {loadError ? <div className="error-box">{loadError}</div> : null}

      {data ? (
        <>
          <div className="tabs" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                className="btn btn-small"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div role="tabpanel">
            {tab === "participants" ? <ParticipantsTab data={data} token={token} reload={reload} /> : null}
            {tab === "heatmap" ? <HeatmapTab data={data} /> : null}
            {tab === "event" ? <EventTab data={data} token={token} reload={reload} /> : null}
          </div>
        </>
      ) : !loadError ? (
        <p className="muted">Loading…</p>
      ) : null}
    </div>
  );
}

function Login({ mock, configError, onToken }: { mock: boolean; configError: string | null; onToken: (t: string) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(configError);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mock) {
        onToken(`mock:${email.trim().toLowerCase()}`);
        return;
      }
      const sb = await getSupabase();
      if (!sb) throw new Error("Supabase is not configured.");
      const { data, error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
      if (error || !data.session) throw new Error("Wrong email or password.");
      onToken(data.session.access_token);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} style={{ maxWidth: 360 }}>
      <h1>Organizer</h1>
      {mock ? <p className="hint">Local mock backend: any email listed in ORGANIZER_EMAILS works, no password.</p> : null}
      <div className="field">
        <label htmlFor="email">Email</label>
        <input id="email" className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      {!mock ? (
        <div className="field">
          <label htmlFor="password">Password</label>
          <input
            id="password"
            className="input"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
      ) : null}
      {error ? <div className="error-box">{error}</div> : null}
      <button type="submit" className="btn btn-primary" disabled={busy}>
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
