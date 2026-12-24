/**
 * The texts only the owner starts, one person at a time, from the team app
 * (docs/GHL-SETUP.md): quote sent, second vehicle, open slot, win back, and
 * the yes to a booking that was waiting for one. The app shows the words
 * first. Sending adds the tag a GoHighLevel workflow listens for; GoHighLevel
 * sends the text, inside its own texting hours.
 *
 * Tried once, now, never kept for later: an offer must not go out hours after
 * it was meant. Each check here is one the workflow makes too. Making it first
 * means the owner hears why, instead of a text that silently never goes.
 *
 * WORDS copy what is typed in GoHighLevel. Change one, change the other.
 */
import { GHL_PIPELINE, MARKETING_TAG, SERVICE_TAG, allowed, client, closeLead, feedConfirm, ghlOn, hasTag, jobWords, noTexts, same } from "./_ghl.mjs";
import { Refused } from "./_crew.mjs";

const WORDS = {
  confirm: "513 Auto Clean: Hi {first}, your detail is confirmed for {day} {arrival}. Reply STOP to opt out, HELP for help. Msg & data rates may apply.",
  quote: "Hey {first}, this is Elijah with 513 Auto Clean. We sent you a quote. If you have any questions, feel free to reply here. Let us know if this is something you're still serious about. Reply STOP to opt out.",
  second: "Hey {first}, Elijah with 513 Auto Clean. We have another slot open {day}, when we're already coming to you. If you have another vehicle, we'll give you 20% off it if you book it for that day. Want it? Just reply. Reply STOP to opt out.",
  gap: "Hey {first}, Elijah with 513 Auto Clean. We have an open slot right around your detail {day}. If you have another vehicle, we'll take 25% off it if we can do both together. Want it? Just reply. Reply STOP to opt out.",
  winback: "Hi {first}, Elijah with 513 Auto Clean. It's been a while since we did your car. If it's ready for another detail, pick a time at 513autoclean.com/book or just reply here. Reply STOP to opt out.",
};
const TAGS = { quote: "quote sent", second: "offer second vehicle", gap: "offer gap slot", winback: "win back" };
/** Sent one lately: the workflow would send nothing. */
const LOCKS = { second: ["second vehicle asked"], winback: ["win back asked", "rebook asked"] };

/**
 * `what`: a key of WORDS. `id`: the booking's calendar event (confirm, second,
 * gap) or the quote request. `phone`: win back. Returns {name, by, text};
 * with `send` it also goes. by: "text", "email", or "nobody" (call them).
 */
export async function ownerText({ store, env, what, id = "", phone = "", send = false, now = Date.now() }) {
  if (!Object.hasOwn(WORDS, what)) throw new Refused("not_found");
  if (!ghlOn(env)) throw new Refused("ghl_off");
  const note = what === "winback" ? null : /^[\w-]{1,200}$/.test(id) ? await store.get(`${what === "quote" ? "lead" : "job"}/${id}`, { type: "json" }) : null;
  if (what !== "winback" && !note) throw new Refused("not_found");
  if (what !== "winback" && !(what === "quote" ? note.done && note.contactId : note.made)) throw new Refused("not_in_yet");
  const gh = client(env);
  const c = note ? await gh.contact(note.contactId) : await gh.find({ phone });
  if (!c?.id) throw new Refused("no_contact");
  if (!allowed(env, { phone: c.phone || phone, email: c.email })) throw new Refused("test_list");

  const texts = Boolean(c.phone) && hasTag(c, SERVICE_TAG) && !noTexts(c);
  const offer = what === "second" || what === "gap" || what === "winback";
  if (offer && !(texts && hasTag(c, MARKETING_TAG))) throw new Refused("no_offers");
  if ((LOCKS[what] ?? []).some((t) => hasTag(c, t))) throw new Refused("asked_lately");
  if (TAGS[what] && hasTag(c, TAGS[what])) throw new Refused("already_sent");
  if (offer) {
    const pipe = await gh.pipeline(GHL_PIPELINE), at = (x) => String(pipe?.stages.find((s) => s.id === x.pipelineStageId)?.name ?? "").trim().toLowerCase();
    const cards = await gh.cards(pipe?.id ?? "", c.id);
    // The workflow reads the day off this person's Confirmed card. With two, it could be the wrong day.
    const confirmed = cards.filter((x) => same(at(x), "confirmed"));
    if (what !== "winback" && (confirmed.length !== 1 || confirmed[0].id !== note.cardId)) throw new Refused(confirmed.length > 1 ? "two_jobs" : "not_confirmed");
    if (what === "winback" && cards.some((x) => ["booked", "confirmed", "in progress"].includes(at(x)))) throw new Refused("has_job");
  }
  if (what === "confirm" && (note.gone || note.yes || note.slotMs <= now)) throw new Refused("already_sent");

  const first = c.firstName || (note?.name ?? "").trim().split(/\s+/)[0] || "there";
  const w = note?.slotMs ? jobWords(note.slotMs, note.windowMin) : { day: "", arrival: "" };
  const out = {
    name: [c.firstName, c.lastName].filter(Boolean).join(" ") || note?.name || "",
    by: texts ? "text" : c.email && !hasTag(c, "no messages") ? "email" : "nobody",
    text: WORDS[what].replace("{first}", first).replace("{day}", w.day).replace("{arrival}", w.arrival),
  };
  if (!send) return out;
  if (what === "confirm") { if (!(await feedConfirm(store, env, id, now))) throw new Refused("not_found"); }
  else await gh.addTags(c.id, [TAGS[what]]);
  if (what === "quote") await closeLead(store, id, now);
  return { ...out, sent: true };
}
