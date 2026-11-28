import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { LoaderCircle } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { AppStoreOptions } from "../../store/AppStore";
import { isCloudEnabled, supabase } from "../../lib/supabase";
import { loadCloudData, pushCloudChanges } from "../../services/cloud";
import { diffAppData, hasChanges } from "../../services/cloudMapping";
import type { AppData, Preferences } from "../../types";
import { Button, Card } from "../ui";
import { AuthScreen } from "./AuthScreen";

export type SyncStatus = "saved" | "saving" | "error";

export interface CloudValue {
  client: SupabaseClient;
  userId: string;
  email: string;
  status: SyncStatus;
  error: string;
  retry: () => void;
  signOut: () => Promise<void>;
}

const CloudContext = createContext<CloudValue | null>(null);
/** Supabase account and sync state, or null when the app runs locally. */
export const useCloud = () => useContext(CloudContext);

/** Work to finish before signing out (e.g. removing this device's push credentials). */
const beforeSignOut: { current: (() => Promise<void>) | null } = { current: null };
export const setBeforeSignOut = (fn: (() => Promise<void>) | null) => {
  beforeSignOut.current = fn;
};

/**
 * Settings for a brand-new account. Name and email come from sign-up; nothing
 * from the demo data is used, and new accounts start with no events, tasks or goals.
 */
const NEW_ACCOUNT_PREFERENCES: Preferences = {
  name: "",
  email: "",
  timezone: "Africa/Accra",
  planningStart: "07:00",
  planningEnd: "21:00",
  weekStartsOn: 1,
  defaultEventReminder: 15,
  defaultTaskReminder: 60,
  preferredPeriod: "morning",
  inAppReminders: true,
};

/** Batches quick successive edits into one write. */
const SYNC_DELAY_MS = 400;

type GateState =
  | { kind: "checking" }
  | { kind: "signed-out" }
  | { kind: "loading"; session: Session }
  | { kind: "load-error"; session: Session; message: string }
  | { kind: "ready"; session: Session; data: AppData };

/**
 * Decides where the app's data lives. Without Supabase settings it renders the
 * app unchanged (localStorage). With them, it requires sign-in, loads the user's
 * rows, and writes every later change back to Supabase.
 */
export function CloudGate({ children }: { children: (store: AppStoreOptions) => ReactNode }) {
  if (!isCloudEnabled || !supabase) return <>{children({})}</>;
  return <SupabaseGate client={supabase}>{children}</SupabaseGate>;
}

function SupabaseGate({
  client,
  children,
}: {
  client: SupabaseClient;
  children: (store: AppStoreOptions) => ReactNode;
}) {
  const [state, setState] = useState<GateState>({ kind: "checking" });
  const [status, setStatus] = useState<SyncStatus>("saved");
  const [error, setError] = useState("");
  const userId = state.kind === "checking" || state.kind === "signed-out" ? null : state.session.user.id;

  // Sync engine: `synced` is what the server is known to hold, `latest` is the app's data.
  const synced = useRef<AppData | null>(null);
  const latest = useRef<AppData | null>(null);
  const inFlight = useRef(false);
  const timer = useRef<number | undefined>(undefined);

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    if (!userId || inFlight.current || !synced.current || !latest.current) return;
    inFlight.current = true;
    const target = latest.current;
    try {
      const changes = diffAppData(synced.current, target);
      if (hasChanges(changes)) await pushCloudChanges(client, userId, changes);
      synced.current = target;
      setError("");
      setStatus(latest.current === target ? "saved" : "saving");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save changes");
      setStatus("error");
    } finally {
      inFlight.current = false;
    }
    // Edits made while the write was in flight go out next.
    if (synced.current === target && latest.current !== target) void flush();
  }, [client, userId]);

  const onDataChange = useCallback(
    (data: AppData) => {
      latest.current = data;
      setStatus("saving");
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), SYNC_DELAY_MS);
    },
    [flush],
  );

  // Track the session. Supabase calls are deferred out of the auth callback.
  useEffect(() => {
    let active = true;
    client.auth.getSession().then(({ data }) => {
      if (!active) return;
      setState(data.session ? { kind: "loading", session: data.session } : { kind: "signed-out" });
    });
    const { data: sub } = client.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      setState((current) => {
        if (!session) return { kind: "signed-out" };
        const currentId =
          current.kind === "checking" || current.kind === "signed-out" ? null : current.session.user.id;
        // Token refreshes keep the loaded data; a different user reloads.
        if (currentId === session.user.id && current.kind !== "checking")
          return { ...current, session } as GateState;
        return { kind: "loading", session };
      });
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [client]);

  // Load the user's data whenever a session needs it.
  const loadingSession = state.kind === "loading" ? state.session : null;
  useEffect(() => {
    if (!loadingSession) return;
    let active = true;
    loadCloudData(client, loadingSession.user, NEW_ACCOUNT_PREFERENCES)
      .then((data) => {
        if (!active) return;
        synced.current = data;
        latest.current = data;
        setStatus("saved");
        setError("");
        setState({ kind: "ready", session: loadingSession, data });
      })
      .catch((e: unknown) => {
        if (active)
          setState({
            kind: "load-error",
            session: loadingSession,
            message: e instanceof Error ? e.message : "Could not load your data",
          });
      });
    return () => {
      active = false;
    };
  }, [client, loadingSession]);

  // Warn before closing the page while changes are unsaved.
  useEffect(() => {
    if (status === "saved") return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [status]);

  const signOut = useCallback(async () => {
    await flush();
    // Stop this device receiving pushes for an account that is no longer signed in here.
    await beforeSignOut.current?.().catch(() => undefined);
    synced.current = latest.current = null;
    await client.auth.signOut();
  }, [client, flush]);

  if (state.kind === "checking" || state.kind === "loading")
    return (
      <main className="page" aria-busy="true">
        <p className="muted">
          <LoaderCircle className="animate-spin" size={16} />{" "}
          {state.kind === "checking" ? "Checking your account…" : "Loading your data…"}
        </p>
      </main>
    );
  if (state.kind === "signed-out") return <AuthScreen client={client} />;
  if (state.kind === "load-error")
    return (
      <main className="page">
        <header className="page-header">
          <div>
            <h1>Couldn't load your data</h1>
            <p>{state.message}</p>
          </div>
        </header>
        <Card className="settings-card">
          <Button onClick={() => setState({ kind: "loading", session: state.session })}>Try again</Button>
          <Button variant="secondary" onClick={() => void client.auth.signOut()}>
            Sign out
          </Button>
        </Card>
      </main>
    );

  const value: CloudValue = {
    client,
    userId: state.session.user.id,
    email: state.session.user.email ?? "",
    status,
    error,
    retry: () => void flush(),
    signOut,
  };
  return (
    <CloudContext.Provider value={value}>
      <KeyedStore key={state.session.user.id}>
        {children({
          initialData: state.data,
          persistLocally: false,
          onDataChange,
        })}
      </KeyedStore>
    </CloudContext.Provider>
  );
}

/** Remounts the store when the signed-in user changes. */
function KeyedStore({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
