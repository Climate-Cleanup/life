// The words and colours for a node's state (src/lib/node-status.ts, `StatusState`), shared by the status panel on the
// dashboard and the node list at /nodes. A plain module, not a client one: a server page reads it as data.
import type { StatusState } from "./node-status";

export const STATE: Record<StatusState, { label: string; dot: string; pulse?: boolean }> = {
  live: { label: "Live", dot: "bg-[#5ee08a]", pulse: true },
  listening: { label: "Listening", dot: "bg-[#5ee08a]" },
  awake: { label: "Awake", dot: "bg-[#a7e3b6]" },
  on: { label: "On", dot: "bg-[#a7e3b6]" },
  asleep: { label: "Asleep", dot: "border-2 border-[#9fbea6]" },
  saving: { label: "Saving its battery", dot: "bg-[#f0b429]" },
  quiet: { label: "Quiet", dot: "bg-[#f0b429]" },
  silent: { label: "Silent", dot: "bg-[#8a948c]" },
  never: { label: "Not heard yet", dot: "bg-[#8a948c]" },
};
