// What's driving PCE: the period, the small charts, and the ranked list of components. The page holds
// every figure; this picks which to show.
(function () {
  "use strict";
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const when = (m) => MONTHS[Number(m.slice(5)) - 1] + " " + m.slice(0, 4);
  const number = (v, places) => {
    if (v === null) return "\u2013";
    const text = Math.abs(v).toFixed(places);
    return (v < 0 && Number(text) ? "\u2212" : "") + text;
  };
  const PERIOD = { 1: "month", 3: "3 months", 6: "6 months", 12: "12 months" };
  const FIRST = 12, LAST = 8; // items shown before "Show all"

  const $ = (id) => document.getElementById(id);
  const data = JSON.parse($("pd-data").textContent), latest = data.months.length - 1;
  const tiles = [...document.querySelectorAll(".pd-part")], order = $("pd-order");
  const body = document.querySelector(".pd-table tbody"), more = document.querySelector(".pd-more");
  const rows = [...body.rows].map((tr) => ({
    tr, adds: JSON.parse(tr.dataset.adds), rates: JSON.parse(tr.dataset.rates),
    bar: tr.querySelector(".pd-bar"), above: tr.querySelector(".measure"),
  }));
  const gap = document.createElement("tr");
  gap.className = "pd-gap";
  gap.append(document.createElement("td"));
  let span = "12", level = "c", all = false, at = null;

  // the row between the first and last items spans the columns this width shows
  const fit = () => { gap.firstChild.colSpan = getComputedStyle($("pd-h2")).display === "none" ? 3 : 6; };

  function draw() {
    const range = (parts) => {
      const v = parts.flatMap((p) => p.h[span]).concat(0);
      return [Math.min(...v), Math.max(...v)];
    };
    const own = range(data.parts.slice(0, 1)), shared = range(data.parts.slice(1)), i = at === null ? latest : at;
    tiles.forEach((tile, k) => {
      const svg = tile.querySelector("svg"), W = svg.clientWidth, H = svg.clientHeight, [lo, hi] = k ? shared : own;
      if (!W || !H) return;
      const top = 6, bottom = H - 20, y = (v) => bottom - ((bottom - top) * (v - lo)) / (hi - lo || 1), w = W / data.months.length;
      let out = "";
      data.parts[k].h[span].forEach((v, j) => {
        const from = y(Math.max(v, 0)), to = y(Math.min(v, 0));
        out += `<rect${j === i ? ' class="pd-on"' : ""} x="${(j * w + w * 0.12).toFixed(1)}" width="${(w * 0.76).toFixed(1)}" y="${from.toFixed(1)}" height="${Math.max(to - from, 0.75).toFixed(1)}"/>`;
      });
      out += `<line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}"/>`;
      data.months.forEach((m, j) => {
        if (m.endsWith("-01") && j * w + 18 <= W) out += `<text x="${(j * w).toFixed(1)}" y="${H - 4}">\u2019${m.slice(2, 4)}</text>`;
      });
      svg.innerHTML = out;
    });
    $("pd-read").textContent = at === null ? "" : when(data.months[i]) + ": " +
      data.parts.map((p, k) => p.name + " " + number(p.h[span][i], 2) + (k ? "" : "%")).join(", ") + ".";
  }

  function lead() {
    const now = (p) => p.h[span][latest], rate = now(data.parts[0]), text = Math.abs(rate).toFixed(2);
    const parts = data.parts.slice(1).sort((a, b) => now(b) - now(a)), top = parts[0];
    const down = parts.filter((p) => now(p) <= -0.005).map((p) => p.name.toLowerCase());
    let said = `PCE prices ${Number(text) ? (rate < 0 ? "fell " : "rose ") + text + "%" : "didn't change"} in the ${PERIOD[span]} to ${when(data.months[latest])}` +
      (span === "3" || span === "6" ? ", at an annual rate." : ".");
    if (now(top) >= 0.005) said += ` ${top.name} added the most, ${number(now(top), 2)} percentage points.`;
    if (down.length) {
      const list = down.length > 1 ? down.slice(0, -1).join(", ") + " and " + down[down.length - 1] : down[0];
      said += ` ${list[0].toUpperCase() + list.slice(1)} held it down.`;
    }
    $("pd-lead").textContent = said;
    tiles.forEach((tile, k) => { tile.querySelector(".pd-value span").textContent = number(now(data.parts[k]), 2); });
  }

  function list() {
    const change = order.value === "change";
    const value = (r) => (change ? r.adds[span][0] - r.adds[span][1] : r.adds[span][0]);
    const shown = rows.filter((r) => r.tr.dataset.in.includes(level)).sort((a, b) => value(b) - value(a));
    const lo = Math.min(0, ...shown.map(value)), hi = Math.max(0, ...shown.map(value)), wide = hi - lo || 1, zero = (-lo / wide) * 100;
    const cut = level === "i" && !all && shown.length > FIRST + LAST;
    rows.forEach((r) => { r.tr.hidden = true; });
    gap.remove();
    shown.forEach((r, i) => {
      const v = value(r), w = (Math.abs(v) / wide) * 100, cells = r.tr.cells;
      r.bar.style.setProperty("--zero", zero + "%");
      r.bar.innerHTML = `<i${v < 0 ? ' class="pd-down"' : ""} style="left:${v < 0 ? zero - w : zero}%;width:${w}%"></i>`;
      cells[2].textContent = number(v, 2);
      cells[3].textContent = change ? number(r.adds[span][0], 2) + ", was " + number(r.adds[span][1], 2) : number(r.adds[span][1], 2);
      cells[4].textContent = number(r.rates[span], span === "1" ? 2 : 1) + (r.rates[span] === null ? "" : "%");
      r.above.hidden = level !== "i";
      r.tr.hidden = cut && i >= FIRST && i < shown.length - LAST;
      body.append(r.tr);
      if (cut && i === FIRST) body.append(gap);
    });
    fit();
    gap.firstChild.textContent = `${shown.length - FIRST - LAST} items in between`;
    more.hidden = level !== "i";
    more.textContent = all ? "Show fewer" : `Show all ${shown.length} items`;
    $("pd-title").textContent = change ? "What changed" : "Ranked";
    $("pd-h1").textContent = change ? "Change" : "Adds to PCE";
    $("pd-h2").textContent = change ? "Adds now" : "A year earlier";
    $("pd-key").textContent = change ? "Red: adds more than a year earlier. Grey: adds less" : lo < 0 ? "Red adds, grey takes away" : "";
  }

  const press = (chip) => [...chip.parentElement.children].forEach((b) => b.setAttribute("aria-pressed", b === chip));
  const spans = document.querySelector(".pd-spans"), tools = document.querySelector(".pd-tools");
  spans.addEventListener("click", (e) => {
    const chip = e.target.closest("button");
    if (!chip) return;
    span = chip.dataset.span;
    press(chip);
    lead(); draw(); list();
  });
  tools.addEventListener("click", (e) => {
    const chip = e.target.closest("button");
    if (!chip) return;
    level = chip.dataset.level;
    all = false;
    press(chip);
    list();
  });
  order.addEventListener("change", list);
  more.addEventListener("click", () => { all = !all; list(); });
  body.addEventListener("click", (e) => {
    const link = e.target.closest("tr").querySelector("a");
    if (link && !e.target.closest("a") && !String(getSelection())) link.click();
  });
  const charts = document.querySelector(".pd-sum");
  charts.addEventListener("pointermove", (e) => {
    const svg = e.target.closest("svg");
    if (!svg) { if (at !== null) { at = null; draw(); } return; }
    const box = svg.getBoundingClientRect();
    at = Math.max(0, Math.min(latest, Math.floor(((e.clientX - box.left) / box.width) * data.months.length)));
    draw();
  });
  charts.addEventListener("pointerleave", () => { at = null; draw(); });
  spans.hidden = tools.hidden = false;
  lead(); list();
  new ResizeObserver(() => { draw(); fit(); }).observe(charts);
})();
