// The node's state now, for the status panel at the top of the node dashboard (src/components/node/NodeStatus.tsx).
// Read from what the node posted, nothing modelled: while it is on WiFi or a cable, its live posts (every LIVE_EVERY_S
// seconds, node/life-live.py; the device keeps the latest and the last fifteen minutes, never more); otherwise its last
// heartbeat, which comes every three hours over 4G. No database here, so the browser can use it too; `nodeStatus` in
// src/lib/node.ts gathers the input. Public like the dashboard: no cell id, no WiFi name, nothing about where it stands.
import { batteryOf, LOW_BATTERY_OK_V } from "./battery";
import { dayStart } from "./clock";
import { METHOD_RULES, ruleWindows } from "./listening";
import { micUsb } from "./mics";
import { POST_EVERY_H } from "./node-signal";

/** A node on WiFi or a cable posts live this often (node/life-live.py); on 4G it never does, to spare the SIM. */
export const LIVE_EVERY_S = 20;
/** A live post counts as live this long: after four missed ones the panel falls back to the last heartbeat. */
export const LIVE_FRESH_S = 90;
/** Live samples the device keeps for the panel's lines: fifteen minutes at LIVE_EVERY_S. */
export const LIVE_KEEP = 45;
const H = 3600e3;
const DAY = 864e5;

export const OPERATORS: Record<string, string> = { "20404": "Vodafone NL", "20408": "KPN", "20416": "Odido (T-Mobile NL)" };

export type Pt = [number, number];
export type Via = "wifi" | "lan" | "4g";
export type StatusState = "live" | "listening" | "awake" | "on" | "asleep" | "saving" | "quiet" | "silent" | "never";
/** One live sample for the lines: [t, piW, cpuTempC, battery or supply volts, rsrp] */
export type LiveSample = [number, number | null, number | null, number | null, number | null];
/** What the device keeps from the live posts (Device.live): the latest, and the samples of the last fifteen minutes. */
export type LiveRow = { at: number; net: { via: Via | null; dBm: number | null }; metrics: Record<string, unknown>; cell: Record<string, unknown> | null; hist: LiveSample[] };
export type SoundNow = {
  /** species heard today (local) and in the past seven days, test detections left out */
  today: number; week: number; detectionsToday: number;
  last: { species: string; t: number } | null;
  /** detections in each of the last 24 hours, oldest first */
  perHour: number[];
};
export type StatusBeat = { t: number; event: string | null; cell: Record<string, unknown> | null; metrics: Record<string, unknown> | null };
export type StatusInput = {
  now: number; lat: number; lon: number; zone: string;
  /** the last heartbeats, oldest first */
  beats: StatusBeat[];
  live: LiveRow | null;
  /** whether the node has ever posted live: it runs life-live, so on WiFi or a cable it reports every LIVE_EVERY_S */
  liveEver: boolean;
  /** the last time any device on the place posted anything: a station that sends detections without heartbeats */
  seenAt: number | null;
  /** the owner's meadow-bird window when it is on: the next one that has not ended (the node calls it "night") */
  night: [number, number] | null;
  sound: SoundNow;
  /** per soil probe, shallow first: its readings of the last two days, oldest first (a probe without one drops out), and
   * when it last sent anything at all (Device.lastSeenAt) */
  soil: { depthCm: number | null; lastAt?: number | null; rows: { t: number; vwc: number | null; tempC: number | null }[] }[];
  /** the battery at every heartbeat of the last ATTENTION_DAYS days, oldest first, and whether the charge controller
   * said it was charging then (a node without one has only the Witty Pi's reading, and `charge` is always false) */
  battery?: { t: number; v: number; charge: boolean }[];
  /** the place's open MIC and MOVED alerts (src/lib/alerts.ts): when they opened, and a MIC alert's own detail */
  alerts?: { kind: "MIC" | "MOVED"; since: number; detail: Record<string, unknown> | null }[];
};

/** How far back the battery is read for `attention`: long enough to see a week without charge. */
export const ATTENTION_DAYS = 14;
/** A run of days without charge is told from this many days of readings, with the battery this much lower at the end. */
const NOCHARGE_MIN_DAYS = 4;
const NOCHARGE_MIN_DROP_V = 0.2;
/** A day's highest reading this much above the day before's counts as a charge: the Witty Pi reads in steps of about
 * 0.06 V, so one step up is noise. */
const NOCHARGE_RISE_V = 0.07;
/** No bird for this many days on which the node listened says something is wrong with how it hears or sends. */
const NOBIRD_DAYS = 3;

/**
 * Something on the node that wants a person, from its own posts and its open alerts, never modelled:
 * - `nocharge`: its battery has only gone down for `days` days (the highest reading of each local day never rose more
 *   than one step), from `fromV` to `toV`, and no charge controller said it was charging in that time (`atLeast`: the
 *   run reaches back to the first reading read, so it may be longer);
 * - `nobird`: no bird came in after `lastBird` (null: never), though it posted from its listening windows on `days`
 *   later days; `queued` is the posts still waiting on the node;
 * - `mic`: the AudioMoth is not working as a microphone (its USB state on the last heartbeat that had one, or an open
 *   MIC alert from it), or the weekly microphone check found one microphone missing or deaf (an open MIC alert);
 * - `moved`: the node hears another 4G mast than the one it was set up under (an open MOVED alert);
 * - `soilzero`: a probe read exactly 0 % water at every reading of the last two days, which no soil does;
 * - `probe`: a probe has sent nothing for a day longer than the node itself.
 */
export type Attention =
  | { kind: "nocharge"; since: number; days: number; atLeast: boolean; fromV: number; toV: number }
  | { kind: "nobird"; lastBird: number | null; days: number; queued: number | null }
  | { kind: "mic"; since: number | null; detail: MicDetail }
  | { kind: "moved"; since: number }
  | { kind: "soilzero"; depthCm: number | null }
  | { kind: "probe"; depthCm: number | null; lastAt: number };
/** What `micText` (src/lib/mics.ts) needs from a MIC alert, and nothing else from it. */
export type MicDetail = { src: string | null; state: string | null; mic: string | null; mode: string | null; db: number | null; bands: number[] };

export type NodeStatusOut = {
  now: number;
  zone: string;
  state: StatusState;
  /** what the numbers come from: a live post, the last heartbeat, or nothing yet */
  source: "live" | "post" | null;
  liveEver: boolean;
  /** when the numbers were measured (the oracle's clock for a live post) */
  at: number | null;
  /** the last heartbeat, whatever the source */
  postAt: number | null;
  /** the link the numbers came over, when the node says */
  via: Via | null;
  /** the listening window the node said it is in (its own word: life-window decides it on the node; "night" is the
   * owner's meadow-bird window, names joined by "+" when windows meet), with its times at the place when the method's
   * windows or the night window give them; outside one, what it does */
  window: { name: string; start: number | null; end: number | null } | null;
  offWindow: string | null;
  /** off after a guard stop until its box is warm (life-window's hold): since when, the board's reading at the last look
   * (null for none, or the first look right after the stop, when the board still has the Pi's warmth), why ("stopped":
   * just stopped; "cold": under the hold's minimum) and when it looks again */
  hold: { since: number | null; boardC: number | null; why: string | null; retryAt: number | null } | null;
  /** why it last woke, as the Witty Pi says: alarm, button, power-connected, voltage-restored, ... */
  wake: string | null;
  /** when it booted: the time of the numbers less its uptime */
  upSince: number | null;
  /** what comes next: a post in the rhythm, the post at a window's end before it sleeps, or its wake for a window (for a
   * quiet node, the wake it has if it is asleep) */
  next: { kind: "post" | "sleep" | "wake"; at: number; name: string | null } | null;
  power: { v: number | null; src: "mppt" | "wittypi" | "usb" | null; piW: number | null; pvW: number | null; charge: string | null; yieldWh: number | null };
  /** the processor and the Witty Pi board; the Pi's throttle flags when the node sent them; the hottest it got (life-heat) */
  heat: { cpuC: number | null; boardC: number | null; throttle: { slowedNow: boolean; slowedSinceBoot: boolean; lowVoltage: boolean } | null; maxC: number | null };
  /** the 4G stick's cell: from the live post, else the latest post that has one (a shutdown post asks the stick
   * nothing, and a bench without the stick has none), with when it was read */
  link: { operator: string | null; rsrp: number | null; rssi: number | null; bars: number | null; wifiDbm: number | null; at: number | null };
  sound: SoundNow;
  soil: { depthCm: number | null; vwc: number | null; tempC: number | null; t: number }[];
  box: { diskFreeMb: number | null; unsent: number | null; clipsWaiting: number | null; load1: number | null };
  /** the lines in the tiles: the last fifteen minutes when live, else the last posts */
  spark: { span: "live" | "posts"; v: Pt[]; piW: Pt[]; pvW: Pt[]; cpuC: Pt[]; rsrp: Pt[]; vwc: Pt[] };
  /** where the battery guard lets it start again (the heartbeat's `recoveryV`, else the default) */
  recoveryV: number;
  /** what wants a person, most pressing first (see `Attention`) */
  attention: Attention[];
};

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === "string" && v ? v : null);
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** Signal bars from LTE RSRP (or RSSI when the stick gives no RSRP): 4 from -80 dBm, 3 from -90, 2 from -100, 1 from -110. */
export function bars(rsrp: number | null, rssi: number | null): number | null {
  if (rsrp !== null) return rsrp >= -80 ? 4 : rsrp >= -90 ? 3 : rsrp >= -100 ? 2 : rsrp >= -110 ? 1 : 0;
  if (rssi !== null) return rssi >= -65 ? 4 : rssi >= -75 ? 3 : rssi >= -85 ? 2 : rssi >= -95 ? 1 : 0;
  return null;
}

/** The Pi's throttle flags (`get_throttled`): the low bits are now, from bit 16 since boot. Slowed is the clock capped,
 * throttled or held at the soft temperature limit; low voltage is the supply sagging under 4.63 V. */
export function throttleOf(v: unknown): { slowedNow: boolean; slowedSinceBoot: boolean; lowVoltage: boolean } | null {
  const s = str(v);
  const f = s && /^0x[0-9a-f]+$/i.test(s) ? parseInt(s, 16) : num(v);
  if (f === null) return null;
  return { slowedNow: (f & 0xe) !== 0, slowedSinceBoot: (f & 0xe0000) !== 0, lowVoltage: (f & 0x10001) !== 0 };
}

export function viaOf(v: unknown): Via | null {
  return v === "wifi" || v === "lan" || v === "4g" ? v : null;
}

/** The method's windows (the ones every node listens to) of the day before, of and after `t`, in order. */
function windowsAround(t: number, lat: number, lon: number, zone: string) {
  return [-1, 0, 1].flatMap((d) => ruleWindows(t + d * DAY, lat, lon, METHOD_RULES, zone));
}

/** Everything the panel shows, from the input `nodeStatus` reads. */
const isoMs = (v: unknown) => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? Date.parse(v) : null);
function holdOf(v: unknown): NodeStatusOut["hold"] {
  const h = obj(v);
  return h ? { since: isoMs(h.since), boardC: num(h.boardC), why: str(h.why), retryAt: isoMs(h.retryAt) } : null;
}

/** A charge controller's word that the battery took a charge at that heartbeat (VE.Direct: power from the panel, a
 * charging state or a yield today). The Witty Pi alone cannot say. */
export function charging(m: Record<string, unknown> | null | undefined): boolean {
  if (!m) return false;
  const pv = num(m.pvW), y = num(m.yieldTodayWh), c = str(m.charge);
  return (pv !== null && pv >= 1) || (y !== null && y > 0) || c === "bulk" || c === "absorption" || c === "float";
}

/** `nocharge`: the run of local days at the end of the readings on which the battery never rose, when it is long and
 * deep enough and no charge controller said it charged in it. */
function noCharge(pts: NonNullable<StatusInput["battery"]>, zone: string): Extract<Attention, { kind: "nocharge" }> | null {
  if (pts.length < 2) return null;
  const days: { day: number; maxV: number; at: number }[] = [];
  for (const p of pts) {
    const day = dayStart(p.t, zone), d = days[days.length - 1];
    if (!d || d.day !== day) days.push({ day, maxV: p.v, at: p.t });
    else if (p.v > d.maxV) { d.maxV = p.v; d.at = p.t; }
  }
  let k = days.length - 1;
  while (k > 0 && days[k].maxV <= days[k - 1].maxV + NOCHARGE_RISE_V) k--;
  const run = days.slice(k), last = pts[pts.length - 1];
  const span = Math.round((run[run.length - 1].day - run[0].day) / DAY);
  if (run.length < NOCHARGE_MIN_DAYS || span < NOCHARGE_MIN_DAYS - 1) return null;
  if (run[0].maxV - last.v < NOCHARGE_MIN_DROP_V) return null;
  if (pts.some((p) => p.t >= run[0].day && p.charge)) return null;
  return { kind: "nocharge", since: run[0].at, days: span, atLeast: k === 0, fromV: run[0].maxV, toV: last.v };
}

/** What wants a person, from the input and what `statusFrom` read from it (see `Attention`), most pressing first. */
function attentionFrom(i: StatusInput, unsent: number | null, postAt: number | null): Attention[] {
  const out: Attention[] = [];
  const nc = noCharge(i.battery ?? [], i.zone);
  if (nc) out.push(nc);

  // the local days after the last bird's day on which the node posted from a listening window
  const lastBird = i.sound.last?.t ?? null;
  const birdDay = lastBird !== null ? dayStart(lastBird, i.zone) : -Infinity;
  const days = new Set<number>();
  for (const b of i.beats) {
    const day = dayStart(b.t, i.zone);
    if (day > birdDay && str(b.metrics?.window)) days.add(day);
  }
  if (days.size >= NOBIRD_DAYS) out.push({ kind: "nobird", lastBird, days: days.size, queued: unsent });

  // the AudioMoth's USB state on the newest heartbeat that has one; an open MIC alert from it says the same
  let usb: ReturnType<typeof micUsb> = null;
  for (let k = i.beats.length - 1; k >= 0 && !usb; k--) usb = micUsb(i.beats[k].metrics?.mic);
  const alerts = i.alerts ?? [];
  const micAlerts = alerts.filter((a) => a.kind === "MIC").sort((a, b) => a.since - b.since);
  if (usb?.fallback) {
    const open = micAlerts.find((a) => a.detail?.src === "usb");
    out.push({ kind: "mic", since: open?.since ?? null, detail: { src: "usb", state: usb.state, mic: "audiomoth", mode: usb.mode, db: null, bands: [] } });
  }
  for (const a of micAlerts) {
    if (a.detail?.src === "usb" && (usb || out.some((x) => x.kind === "mic" && x.detail.src === "usb"))) continue;
    const d = a.detail ?? {};
    out.push({
      kind: "mic", since: a.since,
      detail: { src: str(d.src), state: str(d.state), mic: str(d.mic), mode: str(d.mode), db: num(d.db), bands: Array.isArray(d.bands) ? d.bands.filter((x): x is number => typeof x === "number") : [] },
    });
  }
  const moved = alerts.filter((a) => a.kind === "MOVED").sort((a, b) => a.since - b.since)[0];
  if (moved) out.push({ kind: "moved", since: moved.since });

  for (const p of i.soil) {
    const recent = p.rows.filter((r) => i.now - r.t < 2 * DAY && r.vwc !== null);
    if (recent.length >= 3 && recent.every((r) => r.vwc === 0)) out.push({ kind: "soilzero", depthCm: p.depthCm });
    // a probe that stopped while the node goes on posting: measured against the node's own last post, so a node that
    // is asleep or gone does not make every probe look broken
    else if (p.lastAt != null && postAt !== null && i.now - postAt < 2 * DAY && p.lastAt < postAt - DAY) out.push({ kind: "probe", depthCm: p.depthCm, lastAt: p.lastAt });
  }
  return out;
}

export function statusFrom(i: StatusInput): NodeStatusOut {
  const last = i.beats.length ? i.beats[i.beats.length - 1] : null;
  const live = i.live && i.now - i.live.at < LIVE_FRESH_S * 1000 ? i.live : null;
  const m = live ? live.metrics : (last?.metrics ?? null);
  const at = live ? live.at : (last?.t ?? null);
  const via = live ? live.net.via : viaOf(obj(m?.net)?.via);
  // without heartbeats (a station that only sends detections), the age of its last post of any kind
  const age = last ? i.now - last.t : i.seenAt ? i.now - i.seenAt : Infinity;

  // the window it said it is in: the node's word counts (an owner's own schedule is the node's to know); the times
  // come from the method's windows around the moment it said so, or from the night window
  const winName = str(m?.window);
  const offWindow = str(m?.offWindow);
  let window: NodeStatusOut["window"] = null;
  if (winName && at !== null) {
    const parts = winName.split("+");
    const ws: { name: string; start: number; end: number }[] = windowsAround(at, i.lat, i.lon, i.zone);
    if (i.night) ws.push({ name: "night", start: i.night[0], end: i.night[1] });
    const w = ws.find((x) => x.name.split("+").some((n) => parts.includes(n)) && at >= x.start - 15 * 6e4 && at <= x.end + 15 * 6e4)
      ?? ws.find((x) => at >= x.start && at <= x.end);
    window = { name: winName, start: w?.start ?? null, end: w?.end ?? null };
  }
  // a window that ended a while ago without the post the node sends before it sleeps: that post is missing
  const ended = !live && !offWindow && window?.end != null && window.end + 15 * 6e4 < i.now;

  let state: StatusState;
  if (live) state = "live";
  else if (!last && !i.seenAt) state = "never";
  else if (last && last.event === "shutdown" && age < 36 * H) state = str(m?.wake) === "low-voltage" || offWindow === "hold" ? "saving" : "asleep";
  // in a window it listens for the readings; up outside one (a visit, kept awake, an alarm) it is awake; a desk node
  // without a scheduler says neither and is simply on
  else if (age < (POST_EVERY_H + 1) * H) state = window ? (ended ? "quiet" : "listening") : offWindow ? "awake" : "on";
  else if (age < 36 * H) state = "quiet";
  else state = "silent";

  let next: NodeStatusOut["next"] = null;
  if (state === "asleep" || state === "quiet") {
    const ws: { name: string; start: number }[] = windowsAround(i.now, i.lat, i.lon, i.zone);
    if (i.night) ws.push({ name: "night", start: i.night[0] });
    const w = ws.filter((x) => x.start > i.now).sort((a, b) => a.start - b.start)[0];
    if (w) next = { kind: "wake", at: w.start, name: w.name };
  } else if (state === "live" && window?.end != null && window.end > i.now) {
    next = { kind: "sleep", at: window.end, name: window.name };
  } else if ((state === "listening" || state === "awake" || state === "on") && last) {
    const post = last.t + POST_EVERY_H * H;
    next = window?.end != null && window.end <= post ? { kind: "sleep", at: window.end, name: window.name } : { kind: "post", at: post, name: null };
  }

  const uptimeS = num(m?.uptimeS);
  const running = state === "live" || state === "listening" || state === "awake" || state === "on";
  const batt = batteryOf(m);
  const vin = num(m?.vinV);
  const thr = throttleOf(m?.throttled);
  let maxC: number | null = null;
  for (let k = i.beats.length - 1; k >= 0 && maxC === null; k--) maxC = num(obj(i.beats[k].metrics?.heat)?.maxC);
  let cell = live?.cell ?? null, cellAt = cell ? live!.at : null;
  for (let k = i.beats.length - 1; k >= 0 && !cell; k--) if (i.beats[k].cell) { cell = i.beats[k].cell; cellAt = i.beats[k].t; }
  const plmn = cell?.plmn != null ? String(cell.plmn) : null;
  const rsrp = num(cell?.rsrp), rssi = num(cell?.rssi);

  const soilLast = i.soil
    .map((p) => ({ depthCm: p.depthCm, row: p.rows[p.rows.length - 1] }))
    .filter((p) => p.row && i.now - p.row.t < 2 * DAY)
    .map((p) => ({ depthCm: p.depthCm, vwc: p.row.vwc, tempC: p.row.tempC, t: p.row.t }));
  const vwc = (i.soil.find((p) => p.rows.some((r) => r.vwc !== null))?.rows ?? []).filter((r) => r.vwc !== null).map((r) => [r.t, r.vwc] as Pt);

  let spark: NodeStatusOut["spark"];
  if (live && live.hist.length >= 2) {
    const col = (k: 1 | 2 | 3 | 4) => live.hist.filter((s) => s[k] !== null).map((s) => [s[0], s[k]] as Pt);
    spark = { span: "live", v: col(3), piW: col(1), pvW: [], cpuC: col(2), rsrp: col(4), vwc };
  } else {
    const col = (f: (b: StatusBeat) => number | null) => i.beats.map((b) => [b.t, f(b)] as [number, number | null]).filter((p): p is Pt => p[1] !== null);
    spark = {
      span: "posts",
      v: col((b) => batteryOf(b.metrics)?.v ?? num(b.metrics?.vinV)), piW: col((b) => num(b.metrics?.piW)), pvW: col((b) => num(b.metrics?.pvW)),
      cpuC: col((b) => num(b.metrics?.cpuTempC)), rsrp: col((b) => num(b.cell?.rsrp)), vwc,
    };
  }

  // the guard's restart level: after a stop the node turns its guard off until it is warm (registers at 255, sent as
  // null), so the newest post that names one
  let recoveryV: number | null = null;
  for (let k = i.beats.length - 1; k >= 0 && recoveryV === null; k--) recoveryV = num(i.beats[k].metrics?.recoveryV);
  const postAt = last?.t ?? i.seenAt;
  const unsent = num(m?.unsent);

  return {
    now: i.now, zone: i.zone, state, source: live ? "live" : last ? "post" : null, liveEver: i.liveEver, at, postAt, via,
    window, offWindow, wake: str(m?.wake), hold: holdOf(offWindow === "hold" ? m?.hold : null),
    upSince: running && uptimeS !== null && at !== null ? at - uptimeS * 1000 : null,
    next,
    power: { v: batt?.v ?? vin, src: batt?.src ?? (vin !== null ? "usb" : null), piW: num(m?.piW), pvW: num(m?.pvW), charge: str(m?.charge), yieldWh: num(m?.yieldTodayWh) },
    heat: { cpuC: num(m?.cpuTempC), boardC: num(m?.boxTempC), throttle: thr, maxC },
    link: { operator: plmn ? (OPERATORS[plmn] ?? `network ${plmn}`) : null, rsrp, rssi, bars: bars(rsrp, rssi), wifiDbm: via === "wifi" ? (live?.net.dBm ?? num(obj(m?.net)?.dBm)) : null, at: cell ? cellAt : null },
    sound: i.sound,
    soil: soilLast,
    box: { diskFreeMb: num(m?.diskFreeMb), unsent, clipsWaiting: num(m?.clipsWaiting), load1: num(m?.load1) },
    spark,
    recoveryV: recoveryV ?? LOW_BATTERY_OK_V,
    attention: attentionFrom(i, unsent, postAt),
  };
}

/** The live row a device keeps, as stored (Json), or null when it is missing or malformed. */
export function liveOf(v: unknown): LiveRow | null {
  const o = obj(v);
  const at = num(o?.at);
  if (!o || at === null) return null;
  const net = obj(o.net);
  const hist = Array.isArray(o.hist) ? (o.hist.filter((s) => Array.isArray(s) && s.length === 5 && typeof s[0] === "number") as LiveSample[]) : [];
  return { at, net: { via: viaOf(net?.via), dBm: num(net?.dBm) }, metrics: obj(o.metrics) ?? {}, cell: obj(o.cell), hist };
}
