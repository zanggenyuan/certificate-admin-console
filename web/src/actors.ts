export interface Actor {
  email: string;
  displayName: string;
  token: string;
  tenant: string;
  timezone: string;
}

// Demo harness actors (PRD: no login UI).
export const ACTORS: Actor[] = [
  {
    email: "alice@east.test",
    displayName: "Alice",
    token: "alice-demo-token",
    tenant: "East",
    timezone: "Australia/Sydney",
  },
  {
    email: "bob@west.test",
    displayName: "Bob",
    token: "bob-demo-token",
    tenant: "West",
    timezone: "Australia/Perth",
  },
];

const STORAGE_KEY = "cac.actor.email";

export function loadSelectedActor(): Actor {
  try {
    const email = localStorage.getItem(STORAGE_KEY);
    if (email) {
      const found = ACTORS.find((a) => a.email === email);
      if (found) return found;
    }
  } catch {
    // localStorage unavailable
  }
  return ACTORS[0];
}

export function saveSelectedActor(actor: Actor): void {
  try {
    localStorage.setItem(STORAGE_KEY, actor.email);
  } catch {
    // ignore
  }
}
