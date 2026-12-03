import type { Metadata } from "next";
import Link from "next/link";
import { nodeList, type NodeListRow } from "@/lib/node";
import { attentionLead, attentionText } from "@/lib/node-attention";
import { STATE } from "@/lib/node-words";
import { clockLabel, dayLabel, dayStart, spanLabel } from "@/lib/clock";
export const dynamic = "force-dynamic";

// Every Life Node on one page, each with its state now, the numbers that tell whether it is well, what wants a person,
// and the way into its dashboard and its live board. The same reading as the status panel on each dashboard
// (`nodeStatus`), so the two cannot disagree. Public like the dashboards: names and states, never where a node stands.

export const metadata: Metadata = {
  title: "Life Nodes",
  description: "Every Life Node and how it is doing now: listening or asleep, its battery, the last bird it heard, and what needs attention.",
};

const VIA: Record<string, string> = { wifi: "WiFi", lan: "a cable", "4g": "4G" };

export default async function NodesPage() {
  const { now, rows } = await nodeList();
  const needs = rows.filter((r) => r.status.attention.length > 0).length;
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Life Nodes</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted">
            Every node that has reported, and how it is doing now. Read from what each node posted; nothing here is modelled. Open a node for its dashboard, or its live board for a screen at a stand.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <Link href="/map" className="rounded-md border border-line bg-white px-3 py-1.5 hover:border-accent">On the map</Link>
          <Link href="/node" className="rounded-md bg-accent px-3 py-1.5 font-medium text-white">Build a Life Node</Link>
        </div>
      </div>
      {rows.length > 0 && (
        <p className="mt-4 text-sm text-muted">{rows.length} node{rows.length === 1 ? "" : "s"}{needs ? ` · ${needs} need${needs === 1 ? "s" : ""} attention` : " · all well"}</p>
      )}
      {rows.length === 0 && <p className="mt-6 text-muted">No node has reported yet.</p>}
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {rows.map((r) => <NodeCard key={r.slug} row={r} now={now} />)}
      </div>
    </div>
  );
}

function NodeCard({ row, now }: { row: NodeListRow; now: number }) {
  const s = row.status, z = s.zone;
  const st = STATE[s.state];
  const clock = (t: number) => clockLabel(t, z);
  const when = (t: number) => {
    const d = Math.round((dayStart(t, z) - dayStart(now, z)) / 864e5);
    return d === 0 ? `today at ${clock(t)}` : d === 1 ? `tomorrow at ${clock(t)}` : d === -1 ? `yesterday at ${clock(t)}` : `${dayLabel(t, z)} at ${clock(t)}`;
  };
  const win = (n: string | null) => `${(n ?? "listening").split("+").map((x) => (x === "night" ? "meadow-bird" : x)).join(" and ")} window`;
  let line: string;
  switch (s.state) {
    case "live": line = `Live over ${s.via ? VIA[s.via] : "WiFi or a cable"}${s.window ? `, in its ${win(s.window.name)}` : ""}`; break;
    case "listening": line = `In its ${win(s.window?.name ?? null)}${s.window?.end != null ? ` until ${clock(s.window.end)}` : ""}`; break;
    case "awake": line = "Awake, outside its listening windows"; break;
    case "on": line = "On"; break;
    case "asleep": line = `Asleep since ${s.postAt ? when(s.postAt) : "its last post"}${s.next?.kind === "wake" ? `, wakes ${when(s.next.at)}` : ""}`; break;
    case "saving": line = s.hold ? "Off until its box is warm enough to charge" : `Switched itself off ${s.postAt ? when(s.postAt) : ""} to keep the battery`; break;
    case "quiet": line = `No post for ${s.postAt ? spanLabel(now - s.postAt) : "a while"}`; break;
    case "silent": line = `Nothing heard since ${s.postAt ? `${dayLabel(s.postAt, z)} ${clock(s.postAt)}` : "it was set up"}`; break;
    default: line = "Not heard from yet";
  }
  const p = s.power;
  const battery = p.v !== null ? `${p.v.toFixed(2)} V` : "–";
  const batterySub = p.src === "usb" ? "USB supply" : p.src === "mppt" ? "battery, charge controller" : p.src === "wittypi" ? "battery" : "";
  const href = `/places/${row.slug}/node`;
  return (
    <article className="flex flex-col rounded-lg border border-line bg-white p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold leading-snug"><Link href={href} className="hover:underline">{row.name}</Link></h2>
          <div className="mt-1 flex items-center gap-2 text-sm">
            <span className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${st.dot}`} aria-hidden="true" />
            <span className="font-medium">{st.label}</span>
          </div>
        </div>
        {s.postAt && <span className="shrink-0 text-xs text-muted">last post {spanLabel(now - s.postAt)} ago{s.via ? ` over ${VIA[s.via]}` : ""}</span>}
      </div>
      <p className="mt-2 text-sm text-muted">{line}.</p>
      <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
        <Fact label="Battery" value={battery} sub={batterySub} />
        <Fact label="Last bird" value={row.bird ? row.bird.species : "–"} sub={row.bird ? `${spanLabel(now - row.bird.t)} ago` : "none yet"} small />
        <Fact label="Species" value={String(s.sound.week)} sub="this week" />
      </dl>
      {s.attention.length > 0 && (
        <div className="mt-4 rounded-md border border-amber-300 bg-amber-50 p-3">
          <div className="text-[11px] font-medium uppercase tracking-[0.1em] text-amber-800">Needs attention</div>
          <ul className="mt-1 space-y-1 text-sm leading-snug text-amber-950">
            {s.attention.map((a, k) => <li key={`${a.kind}-${k}`}><span className="font-semibold">{attentionLead(a)}.</span> {attentionText(a, "en", z)}</li>)}
          </ul>
        </div>
      )}
      <div className="mt-auto flex flex-wrap gap-2 pt-4 text-sm">
        <Link href={href} className="rounded-md bg-foreground px-3 py-1.5 font-medium text-white">Dashboard →</Link>
        <Link href={`/places/${row.slug}/demo`} className="rounded-md border border-line px-3 py-1.5 hover:border-accent">Live board</Link>
      </div>
    </article>
  );
}

function Fact({ label, value, sub, small }: { label: string; value: string; sub?: string; small?: boolean }) {
  return (
    <div className="min-w-0 rounded-md border border-line px-2 py-2">
      <dt className="text-[11px] uppercase tracking-[0.08em] text-muted">{label}</dt>
      <dd className={`mt-0.5 truncate font-semibold tabular-nums ${small ? "text-sm leading-6" : "text-lg leading-6"}`} title={value}>{value}</dd>
      {sub && <dd className="truncate text-[11px] text-muted">{sub}</dd>}
    </div>
  );
}
