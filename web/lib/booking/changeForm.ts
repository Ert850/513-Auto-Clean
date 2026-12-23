/**
 * "Change my time": a day, a time, an optional note, and a button. Used by
 * My bookings (js/mybookings.js) and the booking form's last screen
 * (js/funnel.js). What it sends is a request: the booking keeps its time
 * until the owner says yes (netlify/functions/_changes.mjs).
 *
 * Every word from the server goes in as text, never as HTML.
 */
const TZ = "America/New_York";
const PHONE = "(513) 279-2915";
const ERRORS: Record<string, string> = {
  time_taken: "Someone just took that time. Pick another one.",
  too_many: `That\u2019s a lot of changes for one day. Call or text ${PHONE} and we\u2019ll sort it out.`,
  busy: "We\u2019re confirming your last change right now. Try again in a minute.",
  slow_down: "Too many taps at once. Wait a minute and try again.",
};
const TROUBLE = `Something went wrong on our end. Try again in a minute, or call or text ${PHONE}.`;

export interface AskedChange { toMs: number; note?: string; state: "waiting" | "declined" }
type Reply = { ok: boolean; body: { error?: string; startMs?: number; times?: number[]; change?: AskedChange | null } };

const day = (ms: number) => new Date(ms).toLocaleDateString("en-US", { timeZone: TZ, weekday: "long", month: "long", day: "numeric" });
const time = (ms: number) => new Date(ms).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" })
  .replace(":00", "").replace(/\s?AM/, "am").replace(/\s?PM/, "pm");
const when = (ms: number) => `${day(ms)} at ${time(ms)}`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
function button(cls: string, text: string, run: (b: HTMLButtonElement) => void) {
  const b = el("button", cls, text);
  b.type = "button";
  b.addEventListener("click", () => run(b));
  return b;
}
const call = (body: object): Promise<Reply> =>
  fetch("/api/booking-change", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .then((r) => r.json().catch(() => ({})).then((j) => ({ ok: r.ok, body: j })), () => ({ ok: false, body: {} }));

let made = 0;

/**
 * Fills `box`. `who` names the booking, as booking-change.mjs takes it.
 * `help` is what to do when only a person can change this one.
 */
export function changeForm(box: HTMLElement, o: { who: object; startMs: number; change?: AskedChange | null; help: () => void; open?: boolean }): void {
  const n = ++made;
  const say = (text: string) => { const p = el("p", "chg-err", text); p.setAttribute("role", "alert"); return p; };
  const fill = (...parts: Node[]) => { box.className = "chg"; box.replaceChildren(...parts); };

  function rest(change: AskedChange | null | undefined, focus = false) {
    if (change?.state === "waiting") {
      const p = el("p", "chg-wait");
      p.append(el("b", "", "Waiting for us to confirm: "), when(change.toMs) + ".");
      p.tabIndex = -1;
      const keep = button("chg-link", "Keep my old time", (b) => {
        b.disabled = true;
        void call({ ...o.who, action: "keep" }).then((r) => (r.ok ? rest(null, true) : (b.disabled = false, box.append(say(ERRORS[r.body.error ?? ""] ?? TROUBLE)))));
      });
      fill(p, el("p", "chg-note", `We\u2019re holding ${when(o.startMs)} until then. We\u2019ll email you.`), button("chg-link", "Pick a different time", pick), keep);
      if (focus) p.focus();
      return;
    }
    const b = button("btn btn-ghost chg-start", "Change my time", pick);
    fill(...(change?.state === "declined" ? [el("p", "chg-note", `We couldn\u2019t do ${when(change.toMs)}. Your booking stays as it is.`)] : []), b);
    if (focus) b.focus();
  }

  function byHand() {
    fill(el("p", "chg-note", "This one takes a person to change."), button("btn btn-ghost", "Send us a message", o.help));
  }

  function pick() {
    fill(el("p", "chg-note", "Finding open times\u2026"));
    void call({ ...o.who, action: "times" }).then((r) => {
      if (r.body.error === "call_us") return byHand();
      if (!r.ok) { rest(o.change); box.append(say(ERRORS[r.body.error ?? ""] ?? TROUBLE)); return; }
      if (r.body.startMs) o.startMs = r.body.startMs;
      if (!r.body.times?.length) return byHand();
      choose(r.body.times);
    });
  }

  function choose(times: number[]) {
    const days = new Map<string, number[]>();
    for (const ms of times) days.set(day(ms), [...(days.get(day(ms)) ?? []), ms]);
    const field = (id: string, label: string, input: HTMLElement) => {
      const f = el("div", "chg-field"), l = el("label", "", label);
      l.htmlFor = input.id = `chg-${id}-${n}`;
      f.append(l, input);
      return f;
    };
    const daySel = el("select"), timeSel = el("select"), note = el("input");
    note.maxLength = 300;
    note.placeholder = "Add an extra, a different car, a new address";
    daySel.append(new Option("Pick a day", ""), ...[...days.keys()].map((d) => new Option(d, d)));
    const send = button("btn btn-primary chg-send", "Ask for this time", () => {
      send.disabled = true;
      send.textContent = "Sending\u2026";
      box.querySelector(".chg-err")?.remove();
      void call({ ...o.who, action: "ask", toMs: Number(timeSel.value), note: note.value }).then((r) => {
        if (r.ok) { o.change = r.body.change ?? null; return rest(o.change, true); }
        if (r.body.error === "call_us") return byHand();
        send.disabled = false;
        send.textContent = "Ask for this time";
        send.before(say(ERRORS[r.body.error ?? ""] ?? TROUBLE));
      });
    });
    const paint = () => {
      const list = days.get(daySel.value) ?? [];
      timeSel.replaceChildren(new Option(list.length ? "Pick a time" : "Pick a day first", ""), ...list.map((ms) => new Option(time(ms), String(ms))));
      timeSel.disabled = !list.length;
      send.disabled = true;
    };
    daySel.addEventListener("change", paint);
    timeSel.addEventListener("change", () => { send.disabled = !timeSel.value; });
    paint();
    fill(field("day", "New day", daySel), field("time", "New time", timeSel), field("note", "Anything else to change? (optional)", note),
      el("p", "chg-note", `We\u2019ll confirm it first. Until then you keep ${when(o.startMs)}. If the price changes, we\u2019ll tell you before we confirm.`),
      send, button("chg-link", "Never mind", () => rest(o.change, true)));
    daySel.focus();
  }

  if (o.open) pick(); else rest(o.change);
}
