"use strict";
// Renders data/latest.json and data/history.json. Every value from the data is written with textContent,
// never as HTML.

const DATA_URL = "data/latest.json";
const HISTORY_URL = "data/history.json";
const DUE_HOUR_IST = 9;   // a session's data is added overnight and is due by 09:00 IST the next day
const TABS = ["today", "sectors", "all", "method"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SVG_NS = "http://www.w3.org/2000/svg";
const APP = { data: null, bySymbol: {}, history: null, tab: "today" };

// ------------------------------------------------------------------ helpers ----
function el(tag, props, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (["title", "colspan", "scope", "for", "id", "type", "value", "placeholder", "aria-label"].includes(key)) {
      node.setAttribute(key, value);
    } else if (key === "href") node.setAttribute("href", value);    // only fixed, internal links are passed here
    else throw new Error("unexpected attribute " + key);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
function pct(v, digits = 1) {
  if (!isNum(v)) return "–";
  const s = (Math.abs(v) * 100).toFixed(digits);
  if (Number(s) === 0) return (0).toFixed(digits) + "%";
  return (v > 0 ? "+" : "\u2212") + s + "%";
}
function diff(a, b) { return isNum(a) && isNum(b) ? a - b : null; }
function signClass(v) { return !isNum(v) ? "" : v > 0 ? "up" : v < 0 ? "down" : ""; }
function num(v, digits = 2) {
  if (!isNum(v)) return "–";
  return v.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
function parseIso(iso) { const [y, m, d] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); }
function fmtDate(iso, weekday = false) {
  if (!iso) return "–";
  const d = parseIso(iso);
  const text = d.getUTCDate() + " " + MONTHS[d.getUTCMonth()] + " " + d.getUTCFullYear();
  return weekday ? WEEKDAYS[d.getUTCDay()] + " " + text : text;
}
function shortDate(iso) { const d = parseIso(iso); return d.getUTCDate() + " " + MONTHS[d.getUTCMonth()]; }
function isoOf(d) { return d.toISOString().slice(0, 10); }
function fmtIst(utcStamp) {
  const t = new Date(utcStamp);
  if (Number.isNaN(t.getTime())) return "–";
  const ist = new Date(t.getTime() + 330 * 60000);
  const hh = String(ist.getUTCHours()).padStart(2, "0"), mm = String(ist.getUTCMinutes()).padStart(2, "0");
  return fmtDate(isoOf(ist)) + ", " + hh + ":" + mm + " IST";
}
function retCell(v, digits = 1) { return el("td", { class: signClass(v), text: pct(v, digits) }); }
function th(text, cls, title) { return el("th", { class: cls || null, scope: "col", title: title || null, text }); }
function table(headers, rows, cls) {
  return el("div", { class: "table-wrap" },
    el("table", { class: cls || null }, el("thead", {}, el("tr", {}, headers)), el("tbody", {}, rows)));
}
function stat(label, value, valueClass, sub) {
  return el("div", { class: "stat" }, el("div", { class: "label", text: label }),
    el("div", { class: "value " + (valueClass || ""), text: value }), sub ? el("div", { class: "sub", text: sub }) : null);
}
function annualVol(stock) {
  const lv = stock.signals && stock.signals.LOW_VOL_12M;
  return isNum(lv) ? -lv * Math.sqrt(252) : null;
}
function statusTag(stock) {
  if (stock.hold) return el("span", { class: "tag hold", title: stock.hold.reason, text: stock.hold.level === "soft" ? "Short hold" : "On hold" });
  if (!stock.eligible) return el("span", { class: "tag", title: stock.reason, text: "Not eligible" });
  return el("span", { class: "tag ok", text: "Eligible" });
}
function rupees(v) {
  if (!isNum(v)) return "–";
  const s = num(Math.abs(v));
  return Math.abs(v) < 0.005 ? "\u20B90.00" : (v > 0 ? "+" : "\u2212") + "\u20B9" + s;
}
function priceThenCell(p) {
  const shown = isNum(p.added_price) ? p.added_price : p.added_price_actual;
  const adjusted = isNum(p.added_price) && isNum(p.added_price_actual) && Math.abs(p.added_price - p.added_price_actual) >= 0.01;
  return el("td", { title: adjusted ? "Actual price that day: \u20B9" + num(p.added_price_actual) + ", adjusted for a later split or bonus" : null },
    num(shown), adjusted ? el("span", { class: "muted small", text: " adj." }) : null);
}
function stockLink(symbol) {
  const b = el("button", { type: "button", class: "stock-link", title: "Open " + symbol, text: symbol });
  b.addEventListener("click", (e) => { e.stopPropagation(); openStock(symbol); });
  return b;
}
function stockCell(symbol, company, extra) {
  return el("td", { class: "left stock" }, stockLink(symbol), extra || null,
    company ? el("span", { class: "company", text: company }) : null);
}
function clickableRow(symbol, cells) {
  const row = el("tr", { class: "clickable" }, cells);
  row.addEventListener("click", () => openStock(symbol));
  return row;
}
function currentFormation() {
  const open = (APP.data.formations || []).filter((f) => f.status === "open");
  return open.length ? open[open.length - 1] : null;
}

// ------------------------------------------------------------------- charts ----
function svg(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, String(v));
  return node;
}
function svgText(x, y, text, anchor) {
  const t = svg("text", { x, y, "text-anchor": anchor || "start", class: "axis-text" });
  t.textContent = text;
  return t;
}
// series: [{ values: [number|null per label], cls: "s0" }]. Percent values are fractions (0.05 = +5%).
function lineChart(labels, series, opts = {}) {
  const W = 720, H = opts.height || 220, L = 52, R = 14, T = 12, B = 26;
  const all = series.flatMap((s) => s.values).filter(isNum);
  if (labels.length < 2 || all.length < 2) return null;
  let lo = Math.min(...all), hi = Math.max(...all);
  if (opts.percent) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  if (lo === hi) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.08;
  lo -= pad; hi += pad;
  const n = labels.length;
  const x = (i) => L + (i * (W - L - R)) / (n - 1);
  const y = (v) => (opts.invert ? T + ((v - lo) / (hi - lo)) * (H - T - B) : H - B - ((v - lo) / (hi - lo)) * (H - T - B));
  const digits = hi - lo < 0.02 ? 2 : hi - lo < 0.1 ? 1 : 0;     // enough decimals that the gridline labels differ
  const fmt = opts.format || ((v) => pct(v, digits));
  const root = svg("svg", { viewBox: "0 0 " + W + " " + H, class: "chart", role: "img", "aria-label": opts.label || "chart" });
  let gridValues = [0, 1, 2, 3, 4].map((g) => lo + ((hi - lo) * g) / 4);
  if (opts.integer) {       // whole-number gridlines, for ranks
    const step = [1, 2, 5, 10, 20, 25, 50].find((s) => (hi - lo) / s <= 5) || 100;
    gridValues = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) gridValues.push(v);
  }
  for (const v of gridValues) {
    const yy = y(v);
    root.append(svg("line", { x1: L, x2: W - R, y1: yy, y2: yy, class: "grid-line" }));
    root.append(svgText(L - 6, yy + 4, fmt(v), "end"));
  }
  if (opts.percent) root.append(svg("line", { x1: L, x2: W - R, y1: y(0), y2: y(0), class: "zero-line" }));
  const ticks = n <= 3 ? [...Array(n).keys()] : [0, Math.floor((n - 1) / 2), n - 1];
  ticks.forEach((i, k) => root.append(svgText(x(i), H - 6, shortDate(labels[i]), k === 0 ? "start" : k === ticks.length - 1 ? "end" : "middle")));
  if (isNum(opts.marker)) root.append(svg("line", { x1: x(opts.marker), x2: x(opts.marker), y1: T, y2: H - B, class: "marker" }));
  for (const s of series) {
    let d = "", pen = false;
    s.values.forEach((v, i) => {
      if (!isNum(v)) { pen = false; return; }
      d += (pen ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1) + " ";
      pen = true;
    });
    if (d) root.append(svg("path", { d, class: s.cls }));
  }
  return root;
}
function legend(items) {
  return el("div", { class: "legend" }, items.map(([cls, text]) => el("span", {}, el("span", { class: "key " + cls }), text)));
}

// --------------------------------------------------------------- freshness ----
function expectedSession(calendar, nowMs) {
  const holidays = new Set(calendar.holidays || []), special = new Set(calendar.special_sessions || []);
  const ist = new Date(nowMs + 330 * 60000);
  let d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - 86400000);
  if (ist.getUTCHours() < DUE_HOUR_IST) d = new Date(d.getTime() - 86400000);
  for (let i = 0; i < 30; i++) {
    const iso = isoOf(d), wd = d.getUTCDay();
    if (special.has(iso) || (wd !== 0 && wd !== 6 && !holidays.has(iso))) return iso;
    d = new Date(d.getTime() - 86400000);
  }
  return isoOf(d);
}

function freshnessBanner(data) {
  const expected = expectedSession(data.calendar || {}, Date.now());
  const messages = [];
  if (data.latest_session < expected) {
    let text = "This page may be behind: its data ends at the close of " + fmtDate(data.latest_session, true) +
      ", but the data for " + fmtDate(expected, true) + " should have been added by 09:00 IST the next morning.";
    const year = expected.slice(0, 4);
    if (!((data.calendar || {}).holidays || []).some((h) => h.startsWith(year))) {
      text += " (NSE's holiday list for " + year + " has not been added yet, so a market holiday can also cause this message.)";
    }
    messages.push(text);
  }
  if (data.health && data.health.alerts && data.health.alerts.length) {
    messages.push("Data check: " + data.health.alerts.length + " item(s) need a look. See Method and data.");
  }
  const banner = document.getElementById("banner");
  banner.replaceChildren(...messages.map((m) => el("div", { text: m })));
  banner.hidden = messages.length === 0;
}

// -------------------------------------------------------------------- today ----
function renderToday() {
  const data = APP.data;
  const root = document.getElementById("tab-today");
  const parts = [];
  const current = currentFormation();
  const closed = (data.formations || []).filter((f) => f.status === "closed");
  if (data.formation_today) {
    parts.push(el("div", { class: "banner info", text: (current ? "Review day. " : "") + "The ranking at the close of " +
      fmtDate(data.preview.date, true) + " becomes the " + (current ? "new " : "first ") + "Top 10. It is bought at the next trading day's open." }));
  }
  if ((data.formations || []).length) parts.push(renderRecord(data.record, data.formations));
  if (current) parts.push(renderFormation(current));
  if (!current || data.formation_today) parts.push(renderPreview(Boolean(current)));
  parts.push(renderMarket(data.market));
  if (closed.length) parts.push(renderHistory(closed));
  root.replaceChildren(...parts.filter(Boolean));
}

function renderRecord(rec) {
  if (!rec || !rec.formations) return null;
  const ahead = diff(rec.top10, rec.control);
  return el("div", { class: "card" },
    el("h2", { text: "Is it working? Track record since " + fmtDate(rec.since) }),
    el("div", { class: "grid" },
      stat("Top 10, all periods chained", pct(rec.top10), signClass(rec.top10), rec.formations + " period(s), before costs"),
      stat("Other eligible stocks, same dates", pct(rec.control), signClass(rec.control), "the comparison group"),
      stat("Top 10 minus the others", pct(ahead), signClass(ahead), "positive means the picks did better"),
      stat("Finished periods won", rec.quarters_closed ? rec.quarters_top10_ahead + " of " + rec.quarters_closed : "–", "",
        rec.quarters_closed ? "periods where the Top 10 beat the others" : "the first period ends at the next review")),
    el("p", { class: "muted small", text: "A period runs from one review to the next. Each period's Top 10 is compared with every other eligible " +
      "Nifty 100 stock over the same dates, each counted from that period's buy. A few periods prove little either way; " +
      "the contract's test (Phase B) uses many years of history." }));
}

function renderFormation(f) {
  const data = APP.data;
  const onHold = f.picks.filter((p) => p.status === "on hold").length;
  const ahead = diff(f.top10_return, f.control_return);
  const cards = el("div", { class: "grid" },
    stat("Top 10, this period", pct(f.top10_return), signClass(f.top10_return),
      f.picks_up + " of " + f.picks_counted + " up" + (onHold ? " · " + onHold + " on hold, left out" : "")),
    stat("Other eligible stocks (" + f.control_size + ")", pct(f.control_return), signClass(f.control_return),
      isNum(f.control_up_share) ? Math.round(f.control_up_share * 100) + "% of them up" : ""),
    stat("Top 10 minus the others", pct(ahead), signClass(ahead), "positive means the picks are doing better"),
    stat("Nifty100 Equal Weight index", pct(f.ew_index_return), signClass(f.ew_index_return), "for context"));
  const rows = f.picks.map((p) => clickableRow(p.symbol, [
    el("td", { text: String(p.rank) }),
    stockCell(p.symbol, (APP.bySymbol[p.symbol] || {}).group || ""),
    el("td", { class: "left", text: fmtDate(p.added_on) }),
    priceThenCell(p),
    el("td", { text: num(p.price_now) }),
    el("td", { class: signClass(p.change_since_added), text: rupees(p.change_since_added) }),
    retCell(p.return_since_added),
    retCell(p.return),
    el("td", {}, p.status === "on hold" ? el("span", { class: "tag hold", title: p.hold ? p.hold.reason : "", text: "On hold" })
      : el("span", { class: "tag ok", text: "OK" }))]));
  const path = f.path || [];
  const chart = lineChart(path.map((pt) => pt[0]),
    [{ values: path.map((pt) => pt[3]), cls: "s2" }, { values: path.map((pt) => pt[2]), cls: "s1" }, { values: path.map((pt) => pt[1]), cls: "s0" }],
    { percent: true, label: "Top 10 against the other eligible stocks since entry" });
  return el("div", { class: "card" },
    el("h2", { text: "Current Top 10" }),
    el("p", { class: "muted small", text: "This period's list was picked at the close of " + fmtDate(f.signal_date, true) +
      " and bought at the open of " + fmtDate(f.entry_date, true) + " (day " + f.sessions_held + "). It stays fixed until the next review, after the close of " +
      fmtDate(data.next_signal_date, true) + ". Prices are before costs." +
      (f.late ? " This period was recorded after its entry time, so it is not a live record." : "") }),
    cards,
    chart ? el("div", {}, chart, legend([["k0", "Top 10"], ["k1", "Other eligible stocks"], ["k2", "Nifty100 Equal Weight"]])) :
      el("p", { class: "muted small", text: "The daily chart starts after the second trading day." }),
    table([th("#"), th("Stock", "left"), th("In Top 10 since", "left"), th("Price then"), th("Price now"), th("Change"),
      th("Change %"), th("This period", null, "Since this period's buy. The cards above and the comparison with other stocks use this."),
      th("Status")], rows),
    el("p", { class: "muted small", text: "A stock that stays in the Top 10 at a review keeps its original date, so its change keeps counting from then. " +
      "A stock that joins at a review starts from that day's buying price. Prices are adjusted for splits and bonuses. Click a stock for its details." }));
}

function renderPreview(hasCurrent) {
  const data = APP.data;
  const rows = data.preview.top.map((symbol, i) => {
    const s = APP.bySymbol[symbol] || {};
    const r = s.ranks || {};
    return clickableRow(symbol, [
      el("td", { text: String(i + 1) }),
      stockCell(symbol, s.company || ""),
      el("td", { class: "left wrap-sm", text: s.group || "" }),
      el("td", { text: s.signals && isNum(s.signals.BLEND_50_50) ? (s.signals.BLEND_50_50 * 100).toFixed(1) : "–" }),
      el("td", { text: r.MOM_12_1_VOL ? String(r.MOM_12_1_VOL) : "–" }),
      el("td", { text: r.MOM_6_1_VOL ? String(r.MOM_6_1_VOL) : "–" }),
      el("td", { text: r.LOW_VOL_12M ? String(r.LOW_VOL_12M) : "–" }),
      retCell((s.returns || {})["3M"]), retCell((s.returns || {})["12M"]),
      el("td", { text: num(s.close) })]);
  });
  const title = data.formation_today ? (hasCurrent ? "New Top 10" : "First Top 10") + " at the close of " + fmtDate(data.preview.date)
    : hasCurrent ? "If picked today" : "Preview: today's Top 10";
  const intro = "Ranked at the close of " + fmtDate(data.preview.date, true) + " among " + data.eligible_count + " eligible stocks. ";
  const note = data.formation_today ? "These 10 are bought at the next trading day's open." :
    hasCurrent ? "This is not what is held. The held Top 10 above only changes at the next review." :
      "Nothing is bought yet. The first Top 10 is picked at the close of " + fmtDate(data.next_signal_date, true) +
      " and bought at the next trading day's open.";
  return el("div", { class: "card" },
    el("h2", { text: title }),
    el("p", { class: "muted small", text: intro + note }),
    hasCurrent ? null : el("div", { class: "callout plain small", text: "How much each pick has gained or lost since it was bought, " +
      "and how that compares with the other eligible stocks, appears here from " +
      (data.formation_today ? "the next trading day, once these 10 are bought at its open." :
        "the first trading day after " + fmtDate(data.next_signal_date) + ".") + " It is then updated every trading day." }),
    table([th("#"), th("Stock", "left"), th("Sector", "left"), th("Score"), th("Mom 12-1 rank"), th("Mom 6-1 rank"),
      th("Low-vol rank"), th("3M"), th("12M"), th("Close")], rows),
    el("p", { class: "muted small", text: "Score: 0 to 100, half momentum and half low volatility, as percentile ranks. " +
      "Ranks: 1 is best among the " + data.eligible_count + " eligible stocks. Click a stock for its details." }));
}

function renderMarket(m) {
  if (!m) return null;
  const block = (b, label) => {
    const r = b.returns || {};
    return stat(label, num(b.close), "", "1D " + pct(r["1D"]) + " · 1M " + pct(r["1M"]) + " · 3M " + pct(r["3M"]) + " · 12M " + pct(r["12M"]));
  };
  const n = m.nifty100 || {}, e = m.ew || {};
  return el("div", { class: "card" },
    el("h2", { text: "Market" }),
    el("div", { class: "grid" },
      block(n, "Nifty 100"), block(e, "Nifty100 Equal Weight"),
      stat("Nifty 100 valuation", "P/E " + num(n.pe), "", "P/B " + num(n.pb) + " · dividend yield " + num(n.dy) + "%"),
      stat("India VIX", num(m.india_vix), "", "expected volatility, annualized")),
    el("p", { class: "muted small", text: "Price index returns. With dividends (total return index), the Nifty 100 is " +
      pct((n.tri_returns || {})["12M"]) + " and the equal-weight index " + pct((e.tri_returns || {})["12M"]) + " over 12 months." }));
}

function renderHistory(closed) {
  const rows = closed.slice().reverse().map((f) => el("tr", {},
    el("td", { class: "left", text: fmtDate(f.entry_date) + " to " + fmtDate(f.exit_date) }),
    retCell(f.top10_return), retCell(f.control_return), retCell(diff(f.top10_return, f.control_return)), retCell(f.ew_index_return),
    el("td", { text: f.picks_up + " of " + f.picks_counted })));
  return el("div", { class: "card" },
    el("h2", { text: "Past periods" }),
    table([th("Held", "left"), th("Top 10"), th("Other eligible"), th("Difference"), th("Nifty100 EW"), th("Top 10 up")], rows),
    el("p", { class: "muted small", text: "Bought at the entry open, sold at the next review's entry open, before costs." }));
}

// ------------------------------------------------------------------ sectors ----
function renderSectors() {
  const data = APP.data;
  const root = document.getElementById("tab-sectors");
  const top = new Set(data.preview.top);
  const cards = data.sectors.map((s) => {
    const r = s.index_returns || {};
    const rows = s.members.map((symbol) => {
      const st = APP.bySymbol[symbol] || {};
      const rank = (st.ranks || {}).BLEND_50_50;
      const tag = top.has(symbol) ? el("span", { class: "tag ok", text: "Top 10" }) : st.eligible ? null : statusTag(st);
      return clickableRow(symbol, [stockCell(symbol, null, tag ? [" ", tag] : null),
        el("td", { text: rank ? String(rank) : "–" }), retCell((st.returns || {})["3M"]), retCell((st.returns || {})["12M"])]);
    });
    return el("div", { class: "card" },
      el("h3", { text: s.group }),
      el("div", { class: "kv" },
        el("span", {}, el("b", { text: String(s.members.length) }), " stocks"),
        el("span", {}, el("b", { text: String(s.eligible) }), " eligible"),
        el("span", {}, el("b", { text: String(s.in_preview_top10) }), " in today's Top 10")),
      el("div", { class: "kv" },
        el("span", {}, el("b", { text: s.index }), s.index_is_fallback ? " (fallback)" : ""),
        el("span", { text: "1M " + pct(r["1M"]) }), el("span", { text: "3M " + pct(r["3M"]) }), el("span", { text: "12M " + pct(r["12M"]) })),
      el("div", { class: "kv" },
        el("span", { text: "P/E " + num(s.pe) }), el("span", { text: "P/B " + num(s.pb) }), el("span", { text: "Div. yield " + num(s.dy) + "%" })),
      table([th("Stock", "left"), th("Rank"), th("3M"), th("12M")], rows));
  });
  root.replaceChildren(
    el("p", { class: "muted small", text: "Nifty 100 members by NSE industry. Financial services are split using NSE's PSU and private bank index lists. " +
      "Each sector shows the NSE index it maps to, with that index's P/E, P/B and dividend yield as published by NSE. " +
      "These valuations are context only; the score does not use them. Click a stock for its details." }),
    el("div", { class: "sector-grid" }, cards));
}

// ------------------------------------------------------------------ all 100 ----
const COLUMNS = [
  { key: "rank", label: "Rank", get: (s) => (s.ranks || {}).BLEND_50_50, show: (v) => (v ? String(v) : "–") },
  { key: "symbol", label: "Stock", left: true, get: (s) => s.symbol },
  { key: "group", label: "Sector", left: true, get: (s) => s.group },
  { key: "close", label: "Close", get: (s) => s.close, show: (v) => num(v) },
  { key: "1D", label: "1D", ret: true, get: (s) => (s.returns || {})["1D"] },
  { key: "1M", label: "1M", ret: true, get: (s) => (s.returns || {})["1M"] },
  { key: "3M", label: "3M", ret: true, get: (s) => (s.returns || {})["3M"] },
  { key: "6M", label: "6M", ret: true, get: (s) => (s.returns || {})["6M"] },
  { key: "12M", label: "12M", ret: true, get: (s) => (s.returns || {})["12M"] },
  { key: "off_high", label: "From 52w high", ret: true,
    get: (s) => (isNum(s.close) && isNum(s.high_52w) && s.high_52w > 0 && !s.hold ? s.close / s.high_52w - 1 : null) },
  { key: "vol", label: "Volatility", get: annualVol, show: (v) => (isNum(v) ? (v * 100).toFixed(1) + "%" : "–") },
  { key: "m12", label: "Mom 12-1 rank", get: (s) => (s.ranks || {}).MOM_12_1_VOL, show: (v) => (v ? String(v) : "–") },
  { key: "m6", label: "Mom 6-1 rank", get: (s) => (s.ranks || {}).MOM_6_1_VOL, show: (v) => (v ? String(v) : "–") },
  { key: "lv", label: "Low-vol rank", get: (s) => (s.ranks || {}).LOW_VOL_12M, show: (v) => (v ? String(v) : "–") },
  { key: "score", label: "Score", get: (s) => (s.signals || {}).BLEND_50_50, show: (v) => (isNum(v) ? (v * 100).toFixed(1) : "–") },
  { key: "status", label: "Status", left: true, get: (s) => (s.hold ? 2 : s.eligible ? 0 : 1) },
];

function renderAll() {
  const data = APP.data;
  const root = document.getElementById("tab-all");
  const held = new Set(((currentFormation() || {}).picks || []).map((p) => p.symbol));
  const state = { sort: "rank", dir: 1, q: "", group: "", eligibleOnly: false };
  const groups = [...new Set(data.stocks.map((s) => s.group))].sort();
  const search = el("input", { type: "search", placeholder: "Search symbol or company", "aria-label": "Search" });
  const select = el("select", { "aria-label": "Sector" }, el("option", { value: "", text: "All sectors" }),
    groups.map((g) => el("option", { value: g, text: g })));
  const check = el("input", { type: "checkbox", id: "eligible-only" });
  const count = el("span", { class: "muted small" });
  const wrap = el("div", { class: "table-wrap" });

  function draw() {
    const q = state.q.trim().toLowerCase();
    let rows = data.stocks.filter((s) => (!q || s.symbol.toLowerCase().includes(q) || (s.company || "").toLowerCase().includes(q)) &&
      (!state.group || s.group === state.group) && (!state.eligibleOnly || s.eligible));
    const col = COLUMNS.find((c) => c.key === state.sort);
    rows = rows.slice().sort((a, b) => {
      const va = col.get(a), vb = col.get(b);
      const na = va === null || va === undefined, nb = vb === null || vb === undefined;
      if (na || nb) return na === nb ? a.symbol.localeCompare(b.symbol) : na ? 1 : -1;
      const cmp = typeof va === "string" ? va.localeCompare(vb) : va - vb;
      return cmp !== 0 ? cmp * state.dir : a.symbol.localeCompare(b.symbol);
    });
    const head = COLUMNS.map((c) => {
      const mark = state.sort === c.key ? (state.dir === 1 ? " \u25B2" : " \u25BC") : "";
      const cell = el("th", { class: "sortable" + (c.left ? " left" : ""), scope: "col", title: "Sort by " + c.label, text: c.label + mark });
      cell.addEventListener("click", () => {
        if (state.sort === c.key) state.dir = -state.dir;
        else { state.sort = c.key; state.dir = c.ret || c.key === "score" ? -1 : 1; }
        draw();
      });
      return cell;
    });
    const body = rows.map((s) => clickableRow(s.symbol, COLUMNS.map((c) => {
      const v = c.get(s);
      if (c.key === "symbol") return stockCell(s.symbol, s.company, held.has(s.symbol) ? [" ", el("span", { class: "tag ok", text: "Held" })] : null);
      if (c.key === "status") return el("td", { class: "left" }, statusTag(s));
      if (c.key === "group") return el("td", { class: "left wrap-sm", text: s.group });
      if (c.ret) return retCell(v);
      return el("td", { class: c.left ? "left" : null, text: c.show ? c.show(v) : (v === null || v === undefined ? "–" : String(v)) });
    })));
    wrap.replaceChildren(el("table", {}, el("thead", {}, el("tr", {}, head)), el("tbody", {}, body)));
    count.textContent = rows.length + " of " + data.stocks.length + " stocks";
  }
  search.addEventListener("input", () => { state.q = search.value; draw(); });
  select.addEventListener("change", () => { state.group = select.value; draw(); });
  check.addEventListener("change", () => { state.eligibleOnly = check.checked; draw(); });
  root.replaceChildren(
    el("div", { class: "controls" }, search, select, el("label", { for: "eligible-only" }, check, " Eligible only"), count),
    wrap,
    el("p", { class: "muted small", text: "Click a stock for its details. Returns use split- and bonus-adjusted prices; 1M, 3M, 6M and 12M are 21, 63, 126 and 252 trading days. " +
      "Volatility is the last year's daily volatility, annualized. Stocks on hold show no returns until the hold clears." }));
  draw();
}

// -------------------------------------------------------------- stock view ----
function openStock(symbol) {
  const s = APP.bySymbol[symbol];
  if (!s) return;
  const data = APP.data, h = APP.history;
  const dialog = document.getElementById("stock-dialog");
  const current = currentFormation();
  const pick = current ? current.picks.find((p) => p.symbol === symbol) : null;
  const previewRank = data.preview.top.indexOf(symbol);

  document.getElementById("stock-head").replaceChildren(
    el("h2", { id: "stock-title", text: symbol }),
    el("div", { class: "muted", text: s.company }),
    el("div", { class: "tags" }, el("span", { class: "tag", text: s.group }), statusTag(s),
      pick ? el("span", { class: "tag ok", text: "In the current Top 10" }) : null));

  const parts = [];
  if (pick) {
    const thenPrice = isNum(pick.added_price) ? pick.added_price : pick.added_price_actual;
    parts.push(el("div", { class: "callout" },
      el("strong", { text: "In the Top 10 since " + fmtDate(pick.added_on) + ": \u20B9" + num(thenPrice) + " then, \u20B9" + num(pick.price_now) +
        " now, " + rupees(pick.change_since_added) + " (" + pct(pick.return_since_added) + ")" }),
      el("div", { class: "small", text: "Best close since then " + pct(pick.highest_since_added) + ", worst " + pct(pick.lowest_since_added) +
        ". This period (since " + fmtDate(current.entry_date) + "): " + pct(pick.return) + ", against " + pct(current.control_return) +
        " for the other eligible stocks." + (pick.status === "on hold" && pick.hold ? " On hold: " + pick.hold.reason : "") })));
  } else if (previewRank >= 0) {
    parts.push(el("div", { class: "callout plain small", text: "Rank " + (previewRank + 1) + " in today's ranking. " +
      (data.formation_today ? "Today's ranking becomes the Top 10, bought at the next trading day's open." :
        current ? "It is not in the held Top 10, which only changes at the next review (after the close of " + fmtDate(data.next_signal_date) + ")."
          : "Nothing is bought until the first Top 10, picked at the close of " + fmtDate(data.next_signal_date) + ".") }));
  }
  if (!s.eligible) {
    parts.push(el("div", { class: "callout plain small", text: (s.hold ? "On hold: " + s.hold.reason : "Not eligible: " + s.reason) }));
  }

  const vol = annualVol(s);
  const offHigh = isNum(s.close) && isNum(s.high_52w) && !s.hold ? s.close / s.high_52w - 1 : null;
  parts.push(el("div", { class: "grid" },
    stat("Last close", num(s.close), "", fmtDate(s.close_date)),
    stat("Today's rank", s.ranks && s.ranks.BLEND_50_50 ? s.ranks.BLEND_50_50 + " of " + data.eligible_count : "–", "",
      s.signals && isNum(s.signals.BLEND_50_50) ? "score " + (s.signals.BLEND_50_50 * 100).toFixed(1) + " of 100" : ""),
    stat("52-week range", isNum(s.low_52w) && isNum(s.high_52w) ? num(s.low_52w) + " to " + num(s.high_52w) : "–", "",
      isNum(offHigh) ? pct(offHigh) + " from the high" : ""),
    stat("Volatility, 1 year", isNum(vol) ? (vol * 100).toFixed(1) + "%" : "–", "", "annualized")));

  const ret = s.returns || {};
  parts.push(el("h3", { text: "Returns" }),
    table(["1D", "1W", "1M", "3M", "6M", "12M"].map((k) => th(k)), [el("tr", {}, ["1D", "1W", "1M", "3M", "6M", "12M"].map((k) => retCell(ret[k])))], "even"));

  if (h && h.stocks && h.stocks[symbol]) {
    const values = h.stocks[symbol], ew = h.ew || [];
    const start = values.findIndex((v, i) => isNum(v) && isNum(ew[i]));
    if (start >= 0) {
      const labels = h.dates.slice(start);
      const rebased = (arr) => arr.slice(start).map((v) => (isNum(v) ? v / arr[start] - 1 : null));
      let marker = null;
      if (pick) { const m = labels.findIndex((d) => d >= current.entry_date); marker = m >= 0 ? m : null; }
      const chart = lineChart(labels, [{ values: rebased(ew), cls: "s2" }, { values: rebased(values), cls: "s0" }],
        { percent: true, marker, label: symbol + " against the Nifty100 Equal Weight index" });
      if (chart) {
        parts.push(el("h3", { text: "Last 12 months" }), chart,
          legend([["k0", symbol], ["k2", "Nifty100 Equal Weight"]]),
          el("p", { class: "muted small", text: "Weekly closes, adjusted for splits and bonuses, as a change from " + fmtDate(labels[0]) + "." +
            (marker !== null ? " The dotted line marks the day it was bought." : "") }));
      }
    }
  } else if (!h) {
    parts.push(el("p", { class: "muted small", text: "The price chart could not be loaded." }));
  }

  const ranks = (h && h.ranks && h.ranks[symbol]) || [];
  if (ranks.length) {
    const valid = ranks.filter((r) => isNum(r[1]));
    const chart = valid.length >= 2 ? lineChart(ranks.map((r) => r[0]), [{ values: ranks.map((r) => r[1]), cls: "s0" }],
      { invert: true, integer: true, height: 160, format: (v) => String(Math.round(v)), label: "Daily rank" }) : null;
    parts.push(el("h3", { text: "Daily rank" }), chart || null,
      el("p", { class: "muted small", text: "Rank among eligible stocks each trading day, from the scores log (1 is best). " +
        ranks.length + " day(s) logged since " + fmtDate(ranks[0][0]) + "; in the top 10 on " +
        ranks.filter((r) => isNum(r[1]) && r[1] <= 10).length + " of them." }));
  }

  const r = s.ranks || {};
  parts.push(el("h3", { text: "Why it ranks here" }),
    table([th("Signal", "left"), th("Rank"), th("What it measures", "left")], [
      el("tr", {}, el("td", { class: "left", text: "Momentum, 12 months" }), el("td", { text: r.MOM_12_1_VOL ? String(r.MOM_12_1_VOL) : "–" }),
        el("td", { class: "left wrap", text: "12-month return, skipping the last month, per unit of volatility" })),
      el("tr", {}, el("td", { class: "left", text: "Momentum, 6 months" }), el("td", { text: r.MOM_6_1_VOL ? String(r.MOM_6_1_VOL) : "–" }),
        el("td", { class: "left wrap", text: "6-month return, skipping the last month, per unit of volatility" })),
      el("tr", {}, el("td", { class: "left", text: "Low volatility" }), el("td", { text: r.LOW_VOL_12M ? String(r.LOW_VOL_12M) : "–" }),
        el("td", { class: "left wrap", text: "How little the price moved day to day over the last year" })),
      el("tr", {}, el("td", { class: "left", text: "Score (half momentum, half low volatility)" }),
        el("td", { text: r.BLEND_50_50 ? String(r.BLEND_50_50) : "–" }), el("td", { class: "left wrap", text: "The Top 10 are the 10 best scores" }))]));

  const runs = ((data.stints || {})[s.entity_id] || []).slice().reverse();
  parts.push(el("h3", { text: "Times in the Top 10" }));
  parts.push(runs.length ? table([th("In Top 10", "left"), th("Price then"), th("Price at exit / now"), th("Change"), th("Change %"), th("Status", "left")],
    runs.map((r) => el("tr", {},
      el("td", { class: "left", text: fmtDate(r.added_on) + " to " + (r.held ? "now" : fmtDate(r.exit_date)) }),
      priceThenCell(r), el("td", { text: num(r.price_now) }),
      el("td", { class: signClass(r.change_since_added), text: rupees(r.change_since_added) }), retCell(r.return_since_added),
      el("td", { class: "left", text: (r.held ? "held now" : "sold at the review") + ", " + r.periods + " period" + (r.periods > 1 ? "s" : "") }))))
    : el("p", { class: "small", text: (data.formations || []).length ? "Not picked so far." : "No Top 10 has been bought yet." }));

  const actions = ((data.health || {}).corporate_actions || []).filter((a) => a.symbol === symbol);
  if (actions.length) {
    parts.push(el("h3", { text: "Corporate actions" }),
      el("ul", { class: "plain small" }, actions.map((a) => el("li", { text: fmtDate(a.ex_date) + ": " + a.what + " (" + a.source + ", " + a.status + ")" }))));
  }
  document.getElementById("stock-body").replaceChildren(...parts.filter(Boolean));
  if (!dialog.open) dialog.showModal();
  history_replace("#stock=" + encodeURIComponent(symbol));
}

function history_replace(hash) { history.replaceState(null, "", hash); }

// --------------------------------------------------------------- method/data ----
function renderHealth() {
  const data = APP.data, h = data.health || {};
  const parts = [el("h2", { text: "Data health" })];
  parts.push(el("p", { class: "small", text: data.sessions + " trading sessions archived, " + fmtDate(data.first_session) + " to " +
    fmtDate(data.latest_session) + ". Constituents as listed by NSE Indices on " + fmtDate(data.universe_date) + ". " +
    "Last archive run: " + (h.archiver && h.archiver.finished_utc ? fmtIst(h.archiver.finished_utc) : "–") + "." }));
  parts.push(el("h3", { text: "Open issues" }));
  parts.push(h.alerts && h.alerts.length ? el("ul", { class: "plain small" }, h.alerts.map((a) => el("li", { text: a })))
    : el("p", { class: "small", text: "None." }));
  parts.push(el("h3", { text: "Stocks on hold" }));
  parts.push(h.holds && h.holds.length ? el("ul", { class: "plain small" }, h.holds.map((x) => el("li", { text: x.symbol + ": " + x.reason })))
    : el("p", { class: "small", text: "None." }));
  const actions = (h.corporate_actions || []).slice().reverse();
  parts.push(el("h3", { text: "Corporate actions and identity changes" }));
  parts.push(actions.length ? table([th("Stock", "left"), th("Date", "left"), th("What", "left"), th("Source", "left"), th("Status", "left")],
    actions.map((x) => el("tr", {}, el("td", { class: "left", text: x.symbol }), el("td", { class: "left", text: fmtDate(x.ex_date) }),
      el("td", { class: "left", text: x.what }), el("td", { class: "left", text: x.source }), el("td", { class: "left", text: x.status }))))
    : el("p", { class: "small", text: "None in the archive." }));
  parts.push(el("p", { class: "small muted", text: "Cross-check of NSE's two daily price files for tracked stocks: " +
    (h.cross_check_mismatches === 0 ? "no differences." : h.cross_check_mismatches + " difference(s).") }));
  if (h.notice_count) {
    parts.push(el("details", {}, el("summary", { class: "small", text: "Notes (" + h.notice_count + ")" }),
      el("ul", { class: "plain small" }, (h.notices || []).map((n) => el("li", { text: n })))));
  }
  parts.push(el("p", { class: "small muted", text: "Every daily file, score, pick and return is kept in append-only logs. The picks, scores and daily tracking logs are published next to this page in the data folder." }));
  document.getElementById("health").replaceChildren(el("div", { class: "card" }, parts));
}

// --------------------------------------------------------------------- tabs ----
function showTab(name) {
  if (!TABS.includes(name)) name = "today";
  APP.tab = name;
  for (const t of TABS) {
    document.getElementById("tab-" + t).hidden = t !== name;
    document.getElementById("tab-btn-" + t).setAttribute("aria-selected", String(t === name));
  }
}

function routeFromHash() {
  const hash = location.hash.slice(1);
  if (hash.startsWith("stock=")) {
    if (APP.data) openStock(decodeURIComponent(hash.slice(6)));
    return;
  }
  showTab(hash);
}

function init() {
  for (const t of TABS) {
    document.getElementById("tab-btn-" + t).addEventListener("click", () => { history_replace("#" + t); showTab(t); });
  }
  const dialog = document.getElementById("stock-dialog");
  document.getElementById("stock-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener("close", () => history_replace("#" + APP.tab));
  showTab(location.hash.startsWith("#stock=") ? "today" : location.hash.slice(1));

  const historyRequest = fetch(HISTORY_URL, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  fetch(DATA_URL, { cache: "no-store" })
    .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then((data) => {
      if (data.schema !== 1) throw new Error("unexpected data format");
      APP.data = data;
      APP.bySymbol = Object.fromEntries(data.stocks.map((s) => [s.symbol, s]));
      document.getElementById("status").textContent = "Data to the close of " + fmtDate(data.latest_session, true) +
        " · built " + fmtIst(data.generated_at_utc) + " · " + data.eligible_count + " of " + data.universe_count + " stocks eligible";
      freshnessBanner(data);
      renderToday();
      renderSectors();
      renderAll();
      renderHealth();
      return historyRequest.then((h) => { APP.history = h && h.schema === 1 ? h : null; });
    })
    .then(() => { if (location.hash.startsWith("#stock=")) routeFromHash(); })
    .catch((err) => {
      document.getElementById("status").textContent = "Could not load the data.";
      const banner = document.getElementById("banner");
      banner.replaceChildren(el("div", { text: "Could not load " + DATA_URL + ": " + err.message }));
      banner.hidden = false;
    });
}

document.addEventListener("DOMContentLoaded", init);
