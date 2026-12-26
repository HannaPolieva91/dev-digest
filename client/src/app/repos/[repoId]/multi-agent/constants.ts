/** Agents have no colour of their own: one per column position. */
export const AGENT_COLORS = ["#6366f1", "#8b5cf6", "#ec4899", "#14b8a6", "#f97316"] as const;

export const VIEWS = ["columns", "tabs"] as const;
export type View = (typeof VIEWS)[number];
