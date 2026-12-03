/** Checks for the node's status panel (src/lib/node-status.ts): npm run status:test. No database. */
import assert from "node:assert/strict";
import { bars, liveOf, statusFrom, throttleOf, type LiveRow, type StatusBeat, type StatusInput } from "../src/lib/node-status";
import { METHOD_RULES, ruleWindows } from "../src/lib/listening";
import { attentionShort, attentionText } from "../src/lib/node-attention";

const LAT = 52.38, LON = 4.92, ZONE = "Europe/Amsterdam";
const H = 3600e3;
const now = Date.parse("2026-11-09T22:10:00Z");
const base = (over: Partial<StatusInput> = {}): StatusInput => ({
  now, lat: LAT, lon: LON, zone: ZONE, beats: [], live: null, liveEver: false, seenAt: null, night: null,
  sound: { today: 0, week: 0, detectionsToday: 0, last: null, perHour: Array(24).fill(0) }, soil: [], ...over,
});
const beat = (t: number, event: string, metrics: Record<string, unknown> = {}, cell: Record<string, unknown> | null = null): StatusBeat => ({ t, event, cell, metrics });

// nothing yet
assert.equal(statusFrom(base()).state, "never");

// node 1 on 9 November 2026: woken by the button for a visit at 17:47 UTC, nothing since
const visit = beat(Date.parse("2026-11-09T17:47:08Z"), "hourly", { wake: "button", window: null, offWindow: "visit", uptimeS: 24, vinV: 4.67, piW: 3.95, cpuTempC: 17.5, boxTempC: 4.5, throttled: "0x0", diskFreeMb: 50324, unsent: 0 });
let s = statusFrom(base({ beats: [visit] }));
assert.equal(s.state, "quiet", "more than four hours without a post");
assert.equal(s.source, "post");
assert.deepEqual(s.power, { v: 4.67, src: "usb", piW: 3.95, pvW: null, charge: null, yieldWh: null });
assert.equal(s.upSince, null, "no uptime for a node that has gone quiet");
const [nextWinter] = ruleWindows(Date.parse("2026-11-10T12:00:00Z"), LAT, LON, METHOD_RULES, ZONE);
assert.deepEqual(s.next, { kind: "wake", at: nextWinter.start, name: "winter" }, "the wake it has if it is asleep");
// an hour after that post it was awake for the visit, the next post three hours after it
s = statusFrom(base({ beats: [visit], now: visit.t + H }));
assert.equal(s.state, "awake");
assert.equal(s.offWindow, "visit");
assert.deepEqual(s.next, { kind: "post", at: visit.t + 3 * H, name: null });
assert.equal(s.upSince, visit.t - 24e3);

// that morning: woken by its alarm for the winter window, posting from inside it over 4G
const [winter] = ruleWindows(Date.parse("2026-11-09T12:00:00Z"), LAT, LON, METHOD_RULES, ZONE);
assert.equal(winter.name, "winter");
const dawnPost = beat(Date.parse("2026-11-09T06:50:22Z"), "hourly", { window: "winter", wake: "alarm", uptimeS: 185, vinV: 4.73 }, { plmn: "20416", rsrp: -101, rssi: -75, cellId: "123456", tac: "77" });
s = statusFrom(base({ beats: [dawnPost], now: Date.parse("2026-11-09T07:00:00Z") }));
assert.equal(s.state, "listening");
assert.deepEqual(s.window, { name: "winter", start: winter.start, end: winter.end });
assert.deepEqual(s.next, { kind: "sleep", at: winter.end, name: "winter" }, "the window ends before the next post in the rhythm");
assert.equal(s.link.operator, "Odido (T-Mobile NL)");
assert.equal(s.link.bars, 1);
assert.ok(!JSON.stringify(s).includes("123456") && !JSON.stringify(s).includes("cellId"), "never the cell id");

// asleep after the window, waking for tomorrow's
const shutdown = beat(Date.parse("2026-11-09T08:13:22Z"), "shutdown", { window: "winter", wake: "alarm", vinV: 4.73 });
s = statusFrom(base({ beats: [dawnPost, shutdown] }));
assert.equal(s.state, "asleep");
const [tomorrow] = ruleWindows(Date.parse("2026-11-10T12:00:00Z"), LAT, LON, METHOD_RULES, ZONE);
assert.deepEqual(s.next, { kind: "wake", at: tomorrow.start, name: "winter" });
assert.equal(s.upSince, null);
// the shutdown post asks the stick nothing: the signal is the dawn post's, and says when it was read
assert.deepEqual([s.link.operator, s.link.rsrp, s.link.at], ["Odido (T-Mobile NL)", -101, dawnPost.t]);
// the throttle flags only when the node sent them
assert.deepEqual(statusFrom(base({ beats: [visit] })).heat.throttle, { slowedNow: false, slowedSinceBoot: false, lowVoltage: false });
assert.equal(s.heat.throttle, null);
// the owner's meadow-bird window, when it comes first
s = statusFrom(base({ beats: [dawnPost, shutdown], night: [now + H, now + 2 * H] }));
assert.deepEqual(s.next, { kind: "wake", at: now + H, name: "night" });
// in the meadow-bird window, which the node calls "night": its times are the owner's window
const night: [number, number] = [now - H, now + 2 * H];
s = statusFrom(base({ beats: [beat(now - 20 * 6e4, "hourly", { window: "night", wake: "alarm", uptimeS: 2400 })], night }));
assert.equal(s.state, "listening");
assert.deepEqual(s.window, { name: "night", start: night[0], end: night[1] });
assert.deepEqual(s.next, { kind: "sleep", at: night[1], name: "night" }, "the window ends before the next post in the rhythm");
// a window of the owner's own that the method does not know: the node's word counts, without times
s = statusFrom(base({ beats: [beat(now - 20 * 6e4, "hourly", { window: "survey" })] }));
assert.deepEqual([s.state, s.window], ["listening", { name: "survey", start: null, end: null }]);
// the window ended an hour ago and the post it sends before it sleeps never came: a post is missing
s = statusFrom(base({ beats: [dawnPost], now: winter.end + H }));
assert.deepEqual([s.state, s.window?.end], ["quiet", winter.end]);
// the battery guard's stop is not sleep: it starts again with the sun, not at a time
s = statusFrom(base({ beats: [beat(now - 2 * H, "shutdown", { wake: "low-voltage", vinV: 12.55 })] }));
assert.equal(s.state, "saving");
assert.equal(s.next, null);
assert.deepEqual([s.power.v, s.power.src], [12.55, "wittypi"]);
assert.equal(s.hold, null);
// after the guard stop it waits for warmth: the shutdown post of a look says so, with its reading and its next look
s = statusFrom(base({ beats: [beat(now - H, "shutdown", { wake: "alarm", window: null, offWindow: "hold", hold: { since: "2026-11-17T10:00:00Z", checks: 3, boardC: 2.5, why: "cold", retryAt: new Date(now - H / 2).toISOString() } })] }));
assert.equal(s.state, "saving");
assert.deepEqual(s.hold, { since: Date.parse("2026-11-17T10:00:00Z"), boardC: 2.5, why: "cold", retryAt: now - H / 2 });
// a hold rides only with its offWindow
s = statusFrom(base({ beats: [beat(now - H, "shutdown", { wake: "alarm", offWindow: "stop", hold: { why: "cold" } })] }));
assert.deepEqual([s.state, s.hold], ["asleep", null]);
// the charge controller's battery wins over the Witty Pi's input
s = statusFrom(base({ beats: [beat(now - H, "hourly", { battV: 13.31, vinV: 13.1, pvW: 21, charge: "bulk", yieldTodayWh: 140 })] }));
assert.deepEqual(s.power, { v: 13.31, src: "mppt", piW: null, pvW: 21, charge: "bulk", yieldWh: 140 });
// silent after 36 hours
assert.equal(statusFrom(base({ beats: [beat(now - 40 * H, "hourly")] })).state, "silent");
// a station that sends detections and no heartbeats
assert.equal(statusFrom(base({ seenAt: now - H })).state, "on");
assert.equal(statusFrom(base({ seenAt: now - 10 * H })).state, "quiet");

// live on WiFi: the latest post and the last minutes for the lines
const liveRow: LiveRow = {
  at: now - 15e3, net: { via: "wifi", dBm: -61 }, metrics: { window: null, offWindow: "visit", uptimeS: 600, piW: 4.2, cpuTempC: 48, vinV: 5.1 },
  cell: { plmn: "20416", rsrp: -95 }, hist: [[now - 35e3, 4.1, 47, 5.1, -96], [now - 15e3, 4.2, 48, 5.1, -95]],
};
s = statusFrom(base({ beats: [visit], live: liveRow, liveEver: true }));
assert.equal(s.state, "live");
assert.equal(s.source, "live");
assert.equal(s.via, "wifi");
assert.equal(s.link.wifiDbm, -61);
assert.equal(s.link.bars, 2, "the 4G stick's signal, also while it posts over WiFi");
assert.equal(s.spark.span, "live");
assert.deepEqual(s.spark.piW, [[now - 35e3, 4.1], [now - 15e3, 4.2]]);
assert.equal(s.upSince, now - 15e3 - 600e3);
assert.equal(s.liveEver, true);
// a live post older than LIVE_FRESH_S is not live: back to the last heartbeat
s = statusFrom(base({ beats: [visit], live: { ...liveRow, at: now - 100e3 }, liveEver: true }));
assert.equal(s.source, "post");
assert.equal(s.state, "quiet");
// live inside a window: it will sleep at the window's end
s = statusFrom(base({ beats: [dawnPost], live: { ...liveRow, at: Date.parse("2026-11-09T07:00:00Z") - 5e3, metrics: { window: "winter" } }, now: Date.parse("2026-11-09T07:00:00Z") }));
assert.deepEqual([s.state, s.next?.kind, s.next?.at], ["live", "sleep", winter.end]);
// what the device keeps, read back
assert.deepEqual(liveOf(JSON.parse(JSON.stringify(liveRow))), liveRow);
assert.equal(liveOf(null), null);
assert.equal(liveOf({ net: {} }), null);

// the lines from the posts when not live
s = statusFrom(base({ beats: [dawnPost, shutdown] }));
assert.equal(s.spark.span, "posts");
assert.deepEqual(s.spark.rsrp, [[dawnPost.t, -101]]);
assert.deepEqual(s.spark.v, [[dawnPost.t, 4.73], [shutdown.t, 4.73]]);

// soil: the last reading of each probe heard in the past two days, the shallow probe's line
s = statusFrom(base({ soil: [{ depthCm: 10, rows: [{ t: now - 3 * H, vwc: 22.5, tempC: 8 }, { t: now - H, vwc: 23, tempC: 8.2 }] }, { depthCm: 30, rows: [{ t: now - 3 * 864e5, vwc: 30, tempC: 10 }] }] }));
assert.deepEqual(s.soil, [{ depthCm: 10, vwc: 23, tempC: 8.2, t: now - H }], "a probe silent for two days drops out");
assert.deepEqual(s.spark.vwc, [[now - 3 * H, 22.5], [now - H, 23]]);

// signal bars and the Pi's throttle flags
assert.deepEqual([-75, -85, -95, -105, -115].map((r) => bars(r, null)), [4, 3, 2, 1, 0]);
assert.equal(bars(null, -70), 3);
assert.equal(bars(null, null), null);
assert.deepEqual(throttleOf("0x0"), { slowedNow: false, slowedSinceBoot: false, lowVoltage: false });
assert.deepEqual(throttleOf("0x50005"), { slowedNow: true, slowedSinceBoot: true, lowVoltage: true });
assert.deepEqual(throttleOf("0x20000"), { slowedNow: false, slowedSinceBoot: true, lowVoltage: false });
assert.equal(throttleOf("hot"), null);

// --- what wants a person (`attention`), from node 1 at De Groene Afslag, 23 November to 2 December 2026 ---
// its battery at every post (Witty Pi, no charge controller): charged and set out on 23 Nov, then only down
const n1 = Date.parse("2026-12-03T10:46:18Z");
const volts: [string, number][] = [
  ["2026-11-22T08:34:20Z", 13.13], ["2026-11-23T06:38:57Z", 12.45], ["2026-11-23T15:34:46Z", 13.25], ["2026-11-23T15:42:03Z", 13.19],
  ["2026-11-23T16:27:41Z", 13.31], ["2026-11-23T16:34:45Z", 13.25], ["2026-11-24T06:40:39Z", 13.31], ["2026-11-24T08:37:20Z", 13.31],
  ["2026-11-25T06:42:15Z", 13.31], ["2026-11-25T08:38:49Z", 13.19], ["2026-11-26T06:43:35Z", 13.19], ["2026-11-26T08:40:18Z", 13.13],
  ["2026-11-27T06:45:00Z", 13.13], ["2026-11-27T08:41:43Z", 13.07], ["2026-11-28T06:46:30Z", 13.07], ["2026-11-28T08:43:08Z", 13.13],
  ["2026-11-29T06:47:54Z", 13.13], ["2026-11-29T08:44:31Z", 13.07], ["2026-11-30T06:49:13Z", 13.0], ["2026-11-30T08:45:52Z", 12.94],
  ["2026-12-01T06:50:39Z", 12.94], ["2026-12-01T08:47:11Z", 12.82], ["2026-12-02T06:52:00Z", 12.82], ["2026-12-02T08:14:13Z", 12.58],
];
const battery = volts.map(([t, v]) => ({ t: Date.parse(t), v, charge: false }));
// a post at the start and the end of each morning window, the last one the guard's stop
const n1beats = volts.slice(-8).map(([t, v], k, all) => beat(Date.parse(t), k === all.length - 1 ? "shutdown" : "hourly",
  { window: "winter", vinV: v, unsent: k === all.length - 1 ? 4 : 0, recoveryV: k === all.length - 1 ? null : 13, wake: k === all.length - 1 ? "low-voltage" : "alarm" }));
const raven = Date.parse("2026-11-29T07:50:43Z");
const n1input = (over: Partial<StatusInput> = {}) => base({
  now: n1, beats: n1beats, battery,
  sound: { today: 0, week: 2, detectionsToday: 0, last: { species: "Common Raven", t: raven }, perHour: Array(24).fill(0) }, ...over,
});
s = statusFrom(n1input());
assert.equal(s.state, "saving");
assert.equal(s.recoveryV, 13, "the guard's level from the newest post that names one (the stop post turns it off)");
const nc = s.attention.find((a) => a.kind === "nocharge");
assert.deepEqual(nc, { kind: "nocharge", since: Date.parse("2026-11-23T16:27:41Z"), days: 9, atLeast: false, fromV: 13.31, toV: 12.58 }, "down since the day it was charged");
assert.deepEqual(s.attention.find((a) => a.kind === "nobird"), { kind: "nobird", lastBird: raven, days: 3, queued: 4 }, "30 Nov, 1 and 2 Dec without a bird");
assert.equal(s.attention[0].kind, "nocharge", "the battery first");
// a charge controller that said it charged in the run: no warning, whatever the voltage did
assert.ok(!statusFrom(n1input({ battery: battery.map((b, k) => ({ ...b, charge: k === 15 })) })).attention.some((a) => a.kind === "nocharge"));
// three days down is not yet a run; nor is a battery that rose yesterday
assert.ok(!statusFrom(n1input({ battery: battery.slice(-6) })).attention.some((a) => a.kind === "nocharge"));
const risen = [...battery, { t: Date.parse("2026-12-03T07:00:00Z"), v: 13.2, charge: false }];
assert.ok(!statusFrom(n1input({ battery: risen })).attention.some((a) => a.kind === "nocharge"), "a day that rose more than one step is a charge");
// readings that start inside the run: it may be longer than it shows
assert.equal((statusFrom(n1input({ battery: battery.slice(8) })).attention.find((a) => a.kind === "nocharge") as { atLeast: boolean } | undefined)?.atLeast, true);
// a bird yesterday morning: nothing to say about the microphone
assert.ok(!statusFrom(n1input({ sound: { today: 0, week: 2, detectionsToday: 0, last: { species: "Common Raven", t: Date.parse("2026-12-01T07:30:00Z") }, perHour: Array(24).fill(0) } })).attention.some((a) => a.kind === "nobird"));
assert.equal(statusFrom(base()).attention.length, 0, "nothing to say about a node that never posted");
assert.equal(statusFrom(base()).recoveryV, 13, "the default restart level");

// the soil: a probe that reads 0 % at every reading is not in the ground; a probe silent for a day longer than the node
const zeros = [0, 1, 2, 3, 4].map((k) => ({ t: Date.parse("2026-12-02T06:44:00Z") + k * 20 * 6e4, vwc: 0, tempC: 25.8 }));
s = statusFrom(n1input({ soil: [{ depthCm: 10, lastAt: zeros[4].t, rows: zeros }, { depthCm: 30, lastAt: Date.parse("2026-11-14T07:00:00Z"), rows: [] }] }));
assert.deepEqual(s.attention.filter((a) => a.kind === "soilzero" || a.kind === "probe"), [
  { kind: "soilzero", depthCm: 10 },
  { kind: "probe", depthCm: 30, lastAt: Date.parse("2026-11-14T07:00:00Z") },
]);
// a probe in wet soil, and one that stopped together with the node: neither
s = statusFrom(n1input({ now: n1 + 3 * 864e5, soil: [{ depthCm: 10, lastAt: zeros[4].t, rows: zeros.map((r) => ({ ...r, vwc: 31 })) }, { depthCm: 30, lastAt: Date.parse("2026-12-02T07:00:00Z"), rows: [] }] }));
assert.ok(!s.attention.some((a) => a.kind === "soilzero" || a.kind === "probe"));

// the microphone and the mast: the AudioMoth's USB state on the heartbeat, open MIC and MOVED alerts
s = statusFrom(n1input({
  beats: [...n1beats.slice(0, -1), { ...n1beats[n1beats.length - 1], metrics: { ...n1beats[n1beats.length - 1].metrics, mic: "audiomoth/unplugged" } }],
  alerts: [
    { kind: "MOVED", since: Date.parse("2026-11-23T15:34:46Z"), detail: null },
    { kind: "MIC", since: Date.parse("2026-11-03T08:00:00Z"), detail: { n: 0, day: "2026-11-03", mic: "i2s", state: "missing" } },
    { kind: "MIC", since: Date.parse("2026-12-02T06:52:00Z"), detail: { src: "usb", mic: "audiomoth", state: "unplugged", mode: "audiomoth" } },
  ],
}));
const mics = s.attention.filter((a) => a.kind === "mic");
assert.equal(mics.length, 2, "the USB state once, however it came, and the weekly check's alert beside it");
assert.deepEqual(mics[0], { kind: "mic", since: Date.parse("2026-12-02T06:52:00Z"), detail: { src: "usb", state: "unplugged", mic: "audiomoth", mode: "audiomoth", db: null, bands: [] } });
assert.equal(mics[1].kind === "mic" && mics[1].detail.state, "missing");
assert.deepEqual(s.attention.find((a) => a.kind === "moved"), { kind: "moved", since: Date.parse("2026-11-23T15:34:46Z") });
assert.ok(!JSON.stringify(s.attention).includes("cellId"), "never a cell");

// every item has words in both languages, with its numbers and its day
for (const a of s.attention.concat(statusFrom(n1input({ soil: [{ depthCm: 10, lastAt: zeros[4].t, rows: zeros }, { depthCm: 30, lastAt: Date.parse("2026-11-14T07:00:00Z"), rows: [] }] })).attention)) {
  for (const lang of ["en", "nl"] as const) {
    assert.ok(attentionText(a, lang, ZONE).length > 20, `${a.kind} ${lang}`);
    const short = attentionShort(a, lang, ZONE);
    assert.ok(short.length > 4 && short.length < 60, `${a.kind} ${lang} short: ${short}`);
  }
}
assert.match(attentionText(nc!, "en", ZONE), /9 days, from 13\.31 V on Mon 23 Nov to 12\.58 V/);
assert.match(attentionText(nc!, "nl", ZONE), /9 dagen alleen maar gezakt, van 13,31 V op ma 23 nov naar 12,58 V/);
assert.match(attentionText({ kind: "nobird", lastBird: raven, days: 3, queued: 4 }, "en", ZONE), /^Since Sun 29 Nov no bird has come in, though it listened on 3 days since\..*\(4 posts waiting\)\.$/);
// the board's short words: a few, with the same numbers and days
assert.equal(attentionShort(nc!, "en", ZONE), "9 days, 13.31 → 12.58 V");
assert.equal(attentionShort(nc!, "nl", ZONE), "9 dagen, 13,31 → 12,58 V");
assert.equal(attentionShort({ kind: "nobird", lastBird: raven, days: 3, queued: 4 }, "nl", ZONE), "sinds zo 29 nov, 4 berichten wachten");
assert.equal(attentionShort(mics[1], "en", ZONE), "I2S silent since Tue 3 Nov");
assert.equal(attentionShort(mics[0], "nl", ZONE), "AudioMoth zit niet op USB");
assert.equal(attentionShort({ kind: "probe", depthCm: 30, lastAt: Date.parse("2026-11-14T07:00:00Z") }, "en", ZONE), "30 cm silent since Sat 14 Nov");

console.log("status: ok");
