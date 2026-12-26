// The PCE component pages: the chart, drawn from the figures in the page, the order of the
// components, and rows that open on a click anywhere.
(function () {
  "use strict";
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const when = (m) => MONTHS[Number(m.slice(5)) - 1] + " " + m.slice(0, 4);
  const percent = (v, places) => {
    if (v === null) return "\u2013";
    const text = Math.abs(v).toFixed(places);
    return (v < 0 && Number(text) ? "\u2212" : "") + text + "%";
  };

  const body = document.querySelector(".pc-table tbody"), order = document.getElementById("pc-order");
  if (body) {
    const published = [...body.rows];
    const by = (key, sign) => (a, b) => {
      const x = a.dataset[key], y = b.dataset[key];
      return x === "" || y === "" ? (x === "") - (y === "") : sign * (x - y); // no value goes last
    };
    const orders = { share: by("share", -1), fast: by("rate", -1), slow: by("rate", 1) };
    const sort = () => body.append(...(orders[order.value] ? published.slice().sort(orders[order.value]) : published));
    order.addEventListener("change", sort);
    order.parentElement.hidden = false;
    sort(); // the browser may restore the reader's choice on Back
    body.addEventListener("click", (e) => {
      const row = e.target.closest("tr");
      if (row && !e.target.closest("a") && !String(getSelection())) row.querySelector("a").click();
    });
  }

  const svg = document.querySelector(".pc-chart"), source = document.getElementById("pc-data");
  if (!svg || !source) return;
  const data = JSON.parse(source.textContent), read = document.querySelector(".pc-read");
  const chips = document.querySelector(".pc-top .chips");
  let shown = 60, at = null, view;

  function draw() {
    const W = svg.clientWidth, H = svg.clientHeight, from = shown ? Math.max(0, data.months.length - shown) : 0;
    if (!W || !H) return;
    const months = data.months.slice(from), own = data.own.slice(from), all = data.all.slice(from), n = months.length;
    const values = [0, ...own, ...all].filter((v) => v !== null);
    let lo = Math.min(...values), hi = Math.max(...values);
    const raw = (hi - lo || 1) / 4, size = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 5, 10].map((k) => k * size).find((s) => s >= raw * 0.999);
    lo = Math.floor(lo / step + 1e-9) * step;
    hi = Math.ceil(hi / step - 1e-9) * step;
    const right = W - 46, top = 10, bottom = H - 26;
    const x = (i) => (right * i) / Math.max(1, n - 1), y = (v) => bottom - ((bottom - top) * (v - lo)) / (hi - lo);
    view = { n, right };

    let out = "";
    for (let k = 0; k <= Math.round((hi - lo) / step); k++) {
      const v = lo + k * step, zero = Math.abs(v) < step / 1e3;
      out += `<line x1="0" x2="${right}" y1="${y(v)}" y2="${y(v)}"${zero ? ' class="pc-zero"' : ""}/>` +
        `<text x="${W}" y="${y(v) + 4}" text-anchor="end">${percent(zero ? 0 : v, step < 1 ? 1 : 0)}</text>`;
    }
    const januaries = months.map((m, i) => [m, i]).filter(([m]) => m.endsWith("-01"));
    const every = Math.ceil(januaries.length / Math.max(1, Math.floor(right / 56)));
    januaries.filter((_, k) => k % every === 0).forEach(([m, i]) => {
      if (x(i) + 34 <= W) out += `<text x="${x(i)}" y="${H - 6}">${m.slice(0, 4)}</text>`;
    });
    const line = (rows, name) => {
      let d = "", up = true;
      rows.forEach((v, i) => {
        if (v !== null) d += (up ? "M" : "L") + x(i).toFixed(1) + " " + y(v).toFixed(1);
        up = v === null;
      });
      return `<path class="${name}" d="${d}"/>`;
    };
    out += line(all, "") + line(own, "pc-own");
    const i = at === null ? n - 1 : Math.min(at, n - 1);
    if (at !== null) out += `<line class="pc-at" x1="${x(i)}" x2="${x(i)}" y1="${top}" y2="${bottom}"/>`;
    if (own[i] !== null) out += `<circle cx="${x(i)}" cy="${y(own[i])}" r="4.5"/>`;
    svg.innerHTML = out;
    read.textContent = when(months[i]) + ": " + percent(own[i], 1) + (all.length ? ", all PCE " + percent(all[i], 1) : "");
  }

  svg.addEventListener("pointermove", (e) => {
    at = Math.max(0, Math.min(view.n - 1, Math.round(((e.clientX - svg.getBoundingClientRect().left) / view.right) * (view.n - 1))));
    draw();
  });
  svg.addEventListener("pointerleave", () => { at = null; draw(); });
  if (data.months.length > shown) {
    chips.hidden = false;
    chips.addEventListener("click", (e) => {
      const chip = e.target.closest("button");
      if (!chip) return;
      shown = Number(chip.dataset.months);
      chips.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b === chip));
      draw();
    });
  } else shown = 0;
  new ResizeObserver(draw).observe(svg);
})();
