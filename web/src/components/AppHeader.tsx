import { ACTORS, Actor } from "../actors";
import type { MeResponse } from "../api/types";
import { errorLabel } from "../api/client";

interface Props {
  actor: Actor;
  onChange: (actor: Actor) => void;
  me: MeResponse | null;
  meError: unknown;
}

export function AppHeader({ actor, onChange, me, meError }: Props) {
  return (
    <header className="app-header">
      <div className="app-header-left">
        <h1>Certificate Admin Console</h1>
        <label className="actor-select">
          <span>Acting as</span>
          <select
            value={actor.email}
            onChange={(e) => {
              const next = ACTORS.find((a) => a.email === e.target.value);
              if (next) onChange(next);
            }}
          >
            {ACTORS.map((a) => (
              <option key={a.email} value={a.email}>
                {a.displayName} — {a.tenant} · {a.timezone}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="tenant-badge" aria-live="polite">
        <strong>{me?.tenant.name ?? actor.tenant}</strong>
        <span>{me?.tenant.timezone ?? actor.timezone}</span>
        <span className="tenant-actor">{me?.actor.email ?? actor.email}</span>
      </div>
      {meError !== null && (
        <div className="header-error">Could not verify actor: {errorLabel(meError)}</div>
      )}
    </header>
  );
}
