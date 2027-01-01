// The chart on the page about long-run inflation expectations: all three groups against actual
// inflation, or one group's long run against its short run. Drawn with the library live.js uses,
// from the figures in the page. Without JavaScript the page keeps its numbers, bars and notes.
(function () {
  "use strict";
  const LWC = window.LightweightCharts, $ = (id) => document.getElementById(id);
  if (!LWC || !$("ex-data")) return;
  const css = getComputedStyle(document.documentElement), read = (n) => css.getPropertyValue(n).trim();
  const color = (n) => { const v = read(n), inner = /^var\((--[\w-]+)\)$/.exec(v); return inner ? color(inner[1]) : v; };
  const INK = color("--ink"), BLUE = color("--plot-blue"), RED = color("--plot-red"), GREY = color("--plot-grey"), GOAL = color("--plot-reference");
  const lines = {}, raw = JSON.parse($("ex-data").textContent);
  for (const k in raw) if (raw[k].length) lines[k] = raw[k].map(([m, v]) => ({ time: m + "-01", value: v }));
  const NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const when = (t) => NAMES[+t.slice(5, 7) - 1] + " " + t.slice(0, 4);
  const percent = (v) => { const s = Math.abs(v).toFixed(1); return (v < 0 && +s ? "\u2212" : "") + s + "%"; };

  // each view: button, title, lines (series, name, color, dashed), whether to draw the Fed's 2% goal
  // (set for PCE inflation, so only beside PCE figures), and a line explaining a mark on the chart
  const VIEWS = {
    all: ["All three", "Long-run expectations against actual inflation", [["inflation", "Inflation (PCE)", GREY], ["forecasters_long", "Forecasters", INK], ["market_long", "Bond market", BLUE], ["households_5y", "Households", RED]], true, "The households line starts in January 2022, when the question was first asked."],
    forecasters: ["Forecasters", "Forecasters: PCE inflation expected", [["forecasters_short", "Next year", GREY], ["forecasters_long", "5 to 10 years out", INK]], true, ""],
    market: ["Bond market", "Bond market: CPI inflation priced in", [["market_short", "Next 5 years", GREY], ["market_long", "5 to 10 years out", BLUE], ["market_staff", "The same, without risk premiums (Fed staff estimate)", BLUE, true]], false, ""],
    households: ["Households", "Households: inflation expected", [["households_1y", "1 year ahead", GREY], ["households_3y", "3 years ahead", RED, true], ["households_5y", "5 years ahead", RED]], false, "The 5-year question was first asked in January 2022."]
  };
  for (const v of Object.values(VIEWS)) v[2] = v[2].filter(([k]) => lines[k]);
  const end = Object.values(lines).map((r) => r[r.length - 1].time).sort().pop();
  let view = "all", years = 10, drawn = [];

  $("ex-plot").hidden = false;
  const chart = LWC.createChart($("ex-canvas"), {
    autoSize: true, handleScroll: false, handleScale: false,
    layout: { background: { color: color("--paper") }, textColor: color("--plot-text"), fontFamily: '"Archivo", Arial, sans-serif', fontSize: 13, attributionLogo: true },
    grid: { vertLines: { visible: false }, horzLines: { color: color("--plot-grid") } },
    rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.06, bottom: 0.08 } },
    crosshair: { mode: LWC.CrosshairMode.Normal, horzLine: { visible: false, labelVisible: false }, vertLine: { color: color("--plot-zero"), labelBackgroundColor: INK } },
    localization: { timeFormatter: (t) => when(String(t)), priceFormatter: percent },
    timeScale: { borderColor: color("--plot-axis"), minBarSpacing: 0.001, fixLeftEdge: true, fixRightEdge: true, allowBoldLabels: false,
      tickMarkFormatter: (t, kind) => (kind === LWC.TickMarkType.Year ? String(t).slice(0, 4) : "") }
  });

  // A survey's figure stands until the next survey, three months at most
  function valueAt(key, t) {
    if (!t) return lines[key][lines[key].length - 1].value;
    const p = lines[key].filter((r) => r.time <= t).pop();
    return p && Date.parse(t) - Date.parse(p.time) < 93 * 864e5 ? p.value : null;
  }
  function legend(t) {
    const item = (name, value, swatch, dashed) => {
      const span = document.createElement("span"), i = document.createElement("i"), b = document.createElement("b");
      span.className = "plot-item";
      i.style.setProperty("--swatch", swatch);
      if (dashed) i.className = "dashed";
      b.textContent = value;
      span.append(i, name, b);
      return span;
    };
    const first = document.createElement("span");
    first.className = "plot-when";
    first.textContent = t ? when(t) : "Latest, " + when(end);
    const v = VIEWS[view], items = v[2].map(([k, name, c, dashed]) => { const x = valueAt(k, t); return item(name, x === null ? "\u2013" : percent(x), c, dashed); });
    if (v[3]) items.push(item("Fed\u2019s goal", "2%", GOAL, true));
    $("ex-legend").replaceChildren(first, ...items);
  }

  function draw() {
    const [, title, wanted, goal, note] = VIEWS[view], from = years ? +end.slice(0, 4) - years + end.slice(4) : "";
    drawn.forEach((s) => chart.removeSeries(s));
    const times = new Set();
    drawn = wanted.map(([key, , c, dashed]) => {
      const rows = lines[key].filter((r) => r.time >= from);
      rows.forEach((r) => times.add(r.time));
      const s = chart.addSeries(LWC.LineSeries, { color: c, lineWidth: c === GREY ? 2 : 3, lineStyle: dashed ? LWC.LineStyle.Dashed : LWC.LineStyle.Solid, priceLineVisible: false });
      s.setData(rows);
      return s;
    });
    if (goal) drawn[0].createPriceLine({ price: 2, color: GOAL, lineWidth: 2, lineStyle: LWC.LineStyle.Dashed, axisLabelVisible: false });
    const fit = () => chart.timeScale().setVisibleLogicalRange({ from: 0, to: times.size - 0.5 });
    fit();
    requestAnimationFrame(fit); // again once the price axis has its new width
    $("ex-title").textContent = title;
    $("ex-note").textContent = note;
    $("ex-canvas").setAttribute("aria-label", title + ", line chart");
    legend();
    for (const b of $("ex-views").children) b.setAttribute("aria-pressed", String(b.dataset.key === view));
    for (const b of $("ex-spans").children) b.setAttribute("aria-pressed", String(+b.dataset.key === years));
  }

  function buttons(box, pairs, pick) {
    for (const [key, text] of pairs) {
      const b = document.createElement("button");
      b.className = "chip"; b.type = "button"; b.dataset.key = key; b.textContent = text;
      b.addEventListener("click", () => { pick(key); draw(); });
      box.append(b);
    }
  }
  buttons($("ex-views"), Object.entries(VIEWS).map(([k, v]) => [k, v[0]]), (k) => { view = k; });
  buttons($("ex-spans"), [[5, "5Y"], [10, "10Y"], [0, "All"]], (y) => { years = y; });
  chart.subscribeCrosshairMove((p) => legend(p.time ? String(p.time) : null));
  draw();
  // the canvas can't use Archivo until it has loaded; setting the size again redraws the labels
  if (document.fonts && document.fonts.load) document.fonts.load('13px "Archivo"').then(() => chart.applyOptions({ layout: { fontSize: 13 } }), () => {});
})();
