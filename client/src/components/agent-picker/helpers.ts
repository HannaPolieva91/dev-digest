import type { Agent } from "@devdigest/shared";

/** The ticked agents: the user's picks, else every enabled agent. Deleted ones drop out. */
export function selectedAgentIds(agents: Agent[], picked: string[] | null): string[] {
  return agents.filter((a) => (picked ? picked.includes(a.id) : a.enabled)).map((a) => a.id);
}
