/**
 * A pretend PayPal for the demo (server.mjs): the few answers _crewpay.mjs
 * asks for, and buttons that open a box asking what the customer does. It
 * never touches the network and no money exists in it.
 */
const orders = new Map(), byRequest = new Map();
let n = 0;
const answer = (body, status = 200) => new Response(JSON.stringify(body), { status });

export function pretendPaypal(u, init) {
  const body = init.body && u.pathname !== "/v1/oauth2/token" ? JSON.parse(init.body) : null, key = init.headers?.["PayPal-Request-Id"];
  if (u.pathname === "/v1/oauth2/token") return answer({ access_token: "demo", expires_in: 3600 });
  if (u.pathname === "/v2/checkout/orders") {
    if (!byRequest.has(key)) { const id = `DEMOORDER${++n}`; orders.set(id, { id, status: "PAYER_ACTION_REQUIRED", purchase_units: body.purchase_units }); byRequest.set(key, id); }
    return answer(orders.get(byRequest.get(key)), 201);
  }
  const cap = u.pathname.match(/^\/v2\/payments\/captures\/CAP(\w+)$/);
  if (cap) return answer(orders.get(cap[1]).purchase_units[0].payments.captures[0]);
  const m = u.pathname.match(/^\/v2\/checkout\/orders\/(\w+)(\/capture)?$/), o = m && orders.get(m[1]);
  if (!o) return answer({ name: "RESOURCE_NOT_FOUND" }, 404);
  if (m[2] && !o.purchase_units[0].payments) {
    if (o.status !== "APPROVED") return answer({ details: [{ issue: "ORDER_NOT_APPROVED" }] }, 422);
    if (o.how === "decline") { o.status = "PAYER_ACTION_REQUIRED"; return answer({ details: [{ issue: "INSTRUMENT_DECLINED" }] }, 422); }
    const unit = o.purchase_units[0];
    unit.payments = { captures: [{ id: `CAP${o.id}`, status: o.how === "pending" ? "PENDING" : "COMPLETED", amount: unit.amount, custom_id: unit.custom_id }] };
    o.status = "COMPLETED";
  }
  return answer(o);
}

/** What the pretend customer did in the box. `clear`: a pending payment arrives. */
export function approve(id, how) {
  const o = orders.get(id);
  if (how === "clear") { if (o?.purchase_units[0].payments) o.purchase_units[0].payments.captures[0].status = "COMPLETED"; } else if (o) Object.assign(o, { status: "APPROVED", how });
  return { ok: Boolean(o) };
}

export const sdk = `window.paypal = { Buttons: (o) => ({
  isEligible: () => true,
  render: (box) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = o.fundingSource === 'venmo' ? 'Venmo' : 'PayPal';
    b.style.cssText = 'width:100%;height:52px;border-radius:14px;font:italic 800 21px system-ui;text-align:center;' + (o.fundingSource === 'venmo' ? 'background:#008cff;color:#fff' : 'background:#ffc439;color:#003087');
    const open = async () => {
      let id; try { id = await o.createOrder({ paymentSource: o.fundingSource }); } catch (e) { return o.onError(e); }
      const d = document.createElement('dialog');
      d.style.cssText = 'margin:auto;border:0;border-radius:20px;padding:22px;width:min(320px,88vw);display:grid;gap:10px;font:16px system-ui;color:#111;background:#fff';
      d.innerHTML = '<b>Pretend ' + b.textContent + '</b><span>No real money. What does the customer do?</span>' + [['pay', 'Pay'], ['decline', 'Pay, but it’s declined'], ['pending', 'Pay, but it stays pending'], ['lost', 'Pay, then close the page'], ['cancel', 'Cancel']].map((x) => '<button type="button" value="' + x[0] + '" style="min-height:46px;border-radius:12px;background:#eee;color:#111;text-align:center">' + x[1] + '</button>').join('');
      d.onclick = async (e) => {
        const how = e.target.value; if (!how) return;
        d.remove();
        if (how === 'cancel') return o.onCancel({});
        await fetch('/demo-paypal?order=' + id + '&do=' + (how === 'lost' ? 'pay' : how));
        if (how === 'lost') { document.body.innerHTML = '<p style="padding:2rem">The customer closed the page. Watch the detailer’s screen.</p>'; return; }
        o.onApprove({ orderID: id, paymentSource: o.fundingSource }, { restart: open });
      };
      document.body.append(d); d.showModal();
    };
    b.onclick = open;
    document.querySelector(box).append(b);
  }
}) };`;
