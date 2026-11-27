import type { SupabaseClient } from "@supabase/supabase-js";
import { LockKeyhole } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button, Card, Input } from "../ui";

type Mode = "sign-in" | "sign-up";

/** Email and password sign-in for Supabase, built from the existing form components. */
export function AuthScreen({ client }: { client: SupabaseClient }) {
  const [mode, setMode] = useState<Mode>("sign-in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError("");
    setNotice("");
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setNotice("");
    if (mode === "sign-up" && !name.trim()) return setError("Enter your name");
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError("Enter a valid email address");
    if (password.length < 6) return setError("Passwords need at least 6 characters");
    setBusy(true);
    try {
      if (mode === "sign-in") {
        const { error: err } = await client.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (err) setError(err.message);
      } else {
        const { data, error: err } = await client.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { name: name.trim() }, emailRedirectTo: window.location.origin },
        });
        if (err) setError(err.message);
        else if (!data.session) {
          // The project requires email confirmation before the first sign-in.
          setNotice("Check your inbox to confirm your email, then sign in.");
          setMode("sign-in");
          setPassword("");
        }
      }
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="page auth-page">
      <header className="page-header">
        <div>
          <h1>{mode === "sign-in" ? "Welcome back" : "Create your account"}</h1>
          <p>Your schedule, tasks and goals, synced to your account</p>
        </div>
      </header>
      <div className="segmented">
        <button className={mode === "sign-in" ? "selected" : ""} onClick={() => switchMode("sign-in")}>
          Sign in
        </button>
        <button className={mode === "sign-up" ? "selected" : ""} onClick={() => switchMode("sign-up")}>
          Create account
        </button>
      </div>
      <form onSubmit={submit} noValidate>
        <Card className="settings-card">
          {mode === "sign-up" && (
            <Input
              label="Name"
              value={name}
              autoComplete="name"
              onChange={(e) => setName(e.target.value)}
            />
          )}
          <Input
            label="Email"
            type="email"
            value={email}
            autoComplete="email"
            inputMode="email"
            onChange={(e) => setEmail(e.target.value)}
          />
          <Input
            label="Password"
            type="password"
            value={password}
            autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
            error={error || undefined}
            onChange={(e) => setPassword(e.target.value)}
          />
          {notice && <p className="muted">{notice}</p>}
          <Button type="submit" loading={busy}>
            {mode === "sign-in" ? "Sign in" : "Create account"}
          </Button>
        </Card>
      </form>
      <p className="prototype-note">
        <LockKeyhole size={15} /> Each account can only read and change its own data.
      </p>
    </main>
  );
}
