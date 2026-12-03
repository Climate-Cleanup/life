// What a node needs a person for, in words: the `attention` list of the status panel (src/lib/node-status.ts says how
// each item is read from the node's own posts and alerts). One place for the sentences, so the node dashboard, the
// demo board (English and Dutch) and the node list say the same thing. No database here: the browser uses it too.
import { dayLabel, wall } from "./clock";
import { micText } from "./mics";
import type { Attention } from "./node-status";

export type AttentionLang = "en" | "nl";

const WD_NL = ["zo", "ma", "di", "wo", "do", "vr", "za"];
const MON_NL = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
/** "zo 29 nov" */
function dagLabel(t: number, zone: string): string {
  const w = wall(t, zone);
  return `${WD_NL[w.wd]} ${w.d} ${MON_NL[w.mo - 1]}`;
}
const volts = (v: number, lang: AttentionLang) => (lang === "nl" ? v.toFixed(2).replace(".", ",") : v.toFixed(2));
const MIC_NL: Record<string, string> = { audiomoth: "AudioMoth", i2s: "I2S" };
const USB_NL: Record<string, string> = {
  unplugged: "De AudioMoth zit niet op USB. Kijk of de stekker goed zit en of het een datakabel is, geen laadkabel.",
  switch: "De schakelaar van de AudioMoth staat op USB/OFF, dan is hij geen microfoon. Zet hem op DEFAULT.",
  nocard: "De AudioMoth zit op USB maar geeft geen geluidskaart. Haal hem eruit en steek hem opnieuw in, of probeer een andere kabel.",
};

/** One sentence (or two) for an attention item, with its dates in the place's zone. */
export function attentionText(a: Attention, lang: AttentionLang, zone: string): string {
  const day = (t: number) => (lang === "nl" ? dagLabel(t, zone) : dayLabel(t, zone));
  const nl = lang === "nl";
  switch (a.kind) {
    case "nocharge":
      return nl
        ? `De accu is ${a.atLeast ? "al minstens " : ""}${a.days} dagen alleen maar gezakt, van ${volts(a.fromV, lang)} V op ${day(a.since)} naar ${volts(a.toV, lang)} V: er komt niets of te weinig binnen. Hij heeft een paneel nodig dat hem laadt, of een volle accu.`
        : `Its battery has only gone down for ${a.atLeast ? "at least " : ""}${a.days} days, from ${volts(a.fromV, lang)} V on ${day(a.since)} to ${volts(a.toV, lang)} V: nothing, or too little, comes in. It needs a panel that charges it, or a charged battery.`;
    case "nobird": {
      const since = a.lastBird !== null ? (nl ? `Sinds ${day(a.lastBird)}` : `Since ${day(a.lastBird)}`) : nl ? "Nog nooit" : "Never";
      const queued = a.queued ? (nl ? `, of de herkenningen staan nog op de node (${a.queued} berichten wachten)` : `, or its detections are still on the node (${a.queued} posts waiting)`) : "";
      return nl
        ? `${since} is er geen vogel binnengekomen, terwijl hij daarna op ${a.days} dagen luisterde. Misschien zit de microfoon los of is hij afgedekt${queued}.`
        : `${since} no bird has come in, though it listened on ${a.days} days since. The microphone may be unplugged or covered${queued}.`;
    }
    case "mic": {
      const d = a.detail;
      if (nl) {
        const since = a.since !== null ? `Sinds ${day(a.since)}: ` : "";
        if (d.src === "usb") return `${since}${USB_NL[d.state ?? ""] ?? "De AudioMoth werkt niet als microfoon."} Tot dan luistert de node met de I2S-microfoon.`;
        const name = MIC_NL[d.mic ?? ""] ?? "een";
        if (d.state === "missing") return `${since}de ${name}-microfoon gaf bij de wekelijkse controle geen geluidsniveaus, terwijl de andere dat wel deed. Kijk of hij goed is aangesloten.`;
        return `${since}de ${name}-microfoon hoort ${d.db ?? "?"} dB minder dan gewoonlijk naast de andere. Kijk of de opening vuil of nat is, of dicht zit met een spinnenweb.`;
      }
      const text = micText({ src: d.src ?? undefined, state: d.state ?? undefined, mic: d.mic ?? undefined, db: d.db ?? undefined, bands: d.bands });
      return a.since !== null ? `Since ${day(a.since)}, ${text}` : text.charAt(0).toUpperCase() + text.slice(1);
    }
    case "moved":
      return nl
        ? `Sinds ${day(a.since)} hoort hij een andere 4G-mast dan waar hij werd neergezet: misschien is hij verplaatst. Deze pagina toont nog de plek waar hij eerst stond.`
        : `It has heard a different 4G mast since ${day(a.since)} from the one it was set up under: it may have been moved. This page still shows the place it was first set up at.`;
    case "soilzero":
      return nl
        ? `De sensor op ${a.depthCm ?? "?"} cm meet bij elke meting van de afgelopen twee dagen 0% water, wat geen bodem doet: hij zit waarschijnlijk niet in de grond, of is niet goed aangesloten.`
        : `The probe at ${a.depthCm ?? "?"} cm read 0 % water at every reading of the last two days, which no soil does: it is probably not in the ground, or not connected well.`;
    case "probe":
      return nl
        ? `De sensor op ${a.depthCm ?? "?"} cm stuurt niets meer sinds ${day(a.lastAt)}, terwijl de node gewoon berichten bleef sturen.`
        : `The probe at ${a.depthCm ?? "?"} cm has sent nothing since ${day(a.lastAt)}, though the node kept posting.`;
  }
}

/**
 * The item in a few words, for a screen read from a distance (the demo board), set after its lead and a colon:
 * "No charge: 9 days, 13.31 → 12.58 V". The dashboard and the node list keep the full sentence.
 */
export function attentionShort(a: Attention, lang: AttentionLang, zone: string): string {
  const day = (t: number) => (lang === "nl" ? dagLabel(t, zone) : dayLabel(t, zone));
  const nl = lang === "nl";
  switch (a.kind) {
    case "nocharge":
      return nl
        ? `${a.atLeast ? "minstens " : ""}${a.days} dagen, ${volts(a.fromV, lang)} → ${volts(a.toV, lang)} V`
        : `${a.atLeast ? "at least " : ""}${a.days} days, ${volts(a.fromV, lang)} → ${volts(a.toV, lang)} V`;
    case "nobird": {
      const since = a.lastBird !== null ? (nl ? `sinds ${day(a.lastBird)}` : `since ${day(a.lastBird)}`) : nl ? `in ${a.days} dagen luisteren` : `in ${a.days} days of listening`;
      const queued = a.queued ? (nl ? `, ${a.queued} berichten wachten` : `, ${a.queued} posts waiting`) : "";
      return since + queued;
    }
    case "mic": {
      const d = a.detail;
      const name = d.mic === "audiomoth" ? "AudioMoth" : d.mic === "i2s" ? "I2S" : nl ? "een microfoon" : "a microphone";
      const since = a.since !== null ? (nl ? ` sinds ${day(a.since)}` : ` since ${day(a.since)}`) : "";
      if (d.src === "usb") {
        const usb = nl
          ? { unplugged: "AudioMoth zit niet op USB", switch: "schakelaar AudioMoth op USB/OFF", nocard: "AudioMoth geeft geen geluidskaart" }
          : { unplugged: "AudioMoth not on USB", switch: "AudioMoth switched to USB/OFF", nocard: "AudioMoth gives no sound card" };
        return (usb as Record<string, string>)[d.state ?? ""] ?? (nl ? "AudioMoth werkt niet" : "AudioMoth not working");
      }
      if (d.state === "missing") return nl ? `${name} stil${since}` : `${name} silent${since}`;
      return nl ? `${name} hoort ${d.db ?? "?"} dB minder${since}` : `${name} hears ${d.db ?? "?"} dB less${since}`;
    }
    case "moved":
      return nl ? `sinds ${day(a.since)}, misschien verplaatst` : `since ${day(a.since)}, may have been moved`;
    case "soilzero":
      return nl ? `${a.depthCm ?? "?"} cm meet 0% water` : `${a.depthCm ?? "?"} cm reads 0 % water`;
    case "probe":
      return nl ? `${a.depthCm ?? "?"} cm stil sinds ${day(a.lastAt)}` : `${a.depthCm ?? "?"} cm silent since ${day(a.lastAt)}`;
  }
}

/** The item's name, set in bold before its sentence, so a list of them can be read at a glance. */
export function attentionLead(a: Attention, lang: AttentionLang = "en"): string {
  const nl = lang === "nl";
  switch (a.kind) {
    case "nocharge": return nl ? "Geen lading" : "No charge";
    case "nobird": return nl ? "Geen vogels" : "No birds";
    case "mic": return nl ? "Microfoon" : "Microphone";
    case "moved": return nl ? "Andere mast" : "Other mast";
    case "soilzero": return nl ? "Bodemsensor" : "Soil probe";
    case "probe": return nl ? "Bodemsensor" : "Soil probe";
  }
}
