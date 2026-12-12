// Redraws charts that have tooltips or hover, from their own package's vegalite.json and
// data.csv, with the Vega libraries econviz drew them with (sitegen/live.py writes those).
// The static chart.svg stays until the redraw succeeds; if anything fails, it simply stays.
(function () {
  "use strict";
  var frames = document.querySelectorAll(".exhibit-frame[data-live]");
  if (!frames.length || !window.fetch || !window.Promise) return;

  // data.csv as econviz writes it (Python's csv module): quoted fields may hold commas, doubled
  // quotes and line breaks.
  function parseCsv(text) {
    var rows = [], row = [], field = "", i = 0, quoted = false, c;
    while (i < text.length) {
      c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { field += '"'; i += 2; continue; }
        if (c === '"') { quoted = false; i++; continue; }
        field += c; i++; continue;
      }
      if (c === '"') { quoted = true; i++; continue; }
      if (c === ",") { row.push(field); field = ""; i++; continue; }
      if (c === "\r") { i++; continue; }
      if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; i++; continue; }
      field += c; i++;
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  // The same values econviz's csv_to_rows hands the renderer: value and value2 numbers or null,
  // isolated an integer, everything else text or null.
  function plotted(text) {
    var table = parseCsv(text), head = table[0] || [], out = [];
    for (var r = 1; r < table.length; r++) {
      var row = {};
      for (var k = 0; k < head.length; k++) {
        var name = head[k], v = table[r][k] === undefined ? "" : table[r][k];
        if (name === "value" || name === "value2") row[name] = v === "" ? null : Number(v);
        else if (name === "isolated") row[name] = v === "" ? 0 : parseInt(v, 10);
        else row[name] = v === "" ? null : v;
      }
      out.push(row);
    }
    return out;
  }

  function get(url, as) {
    return fetch(url, { credentials: "same-origin" }).then(function (r) {
      if (!r.ok) throw new Error(url + ": " + r.status);
      return as === "json" ? r.json() : r.text();
    });
  }

  // econviz draws with no data URLs allowed; the browser loads nothing a spec names either. A
  // Vega loader that refuses every request (vega-embed takes any object with load()).
  function refuse(uri) { return Promise.reject(new Error("blocked: " + uri)); }
  var noLoading = { options: {}, fileAccess: false, load: refuse, sanitize: refuse, http: refuse, file: refuse };

  // The redraw takes the static chart's box (its viewBox), so the page doesn't move and the chart
  // scales with the column as before. The browser measures text itself, so its own size can be a
  // pixel off econviz's (a label measured 1px narrower); keeping econviz's box keeps every mark
  // where econviz put it.
  function fitToFrame(svg, old) {
    var box = old && old.getAttribute("viewBox");
    var w = svg.getAttribute("width"), h = svg.getAttribute("height");
    if (box) svg.setAttribute("viewBox", box);
    else if (!svg.getAttribute("viewBox") && w && h) svg.setAttribute("viewBox", "0 0 " + w + " " + h);
    var vb = svg.getAttribute("viewBox").split(/[\s,]+/);
    svg.removeAttribute("width");
    svg.removeAttribute("height");
    svg.classList.add("chart-svg");
    svg.style.aspectRatio = vb[2] + " / " + vb[3];
    var title = old && old.querySelector("title");
    if (title) {
      svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", title.textContent);
    }
  }

  function draw(frame) {
    var lib = (window.econVega || {})[frame.getAttribute("data-vl")];
    if (!lib) return Promise.reject(new Error("no Vega bundle for " + frame.getAttribute("data-vl")));
    var base = frame.getAttribute("data-live");
    var fonts = document.fonts && document.fonts.load
      ? document.fonts.load("12px Inter").then(function () { return document.fonts.ready; })
      : Promise.resolve();
    return Promise.all([get(base + "vegalite.json", "json"), get(base + "data.csv", "text"), fonts])
      .then(function (got) {
        var spec = got[0];
        spec.datasets = { plotted: plotted(got[1]) };
        var holder = document.createElement("div");
        holder.className = "chart-live";
        return lib.embed(holder, spec, {
          renderer: "svg", actions: false, defaultStyle: false, tooltip: true, loader: noLoading
        }).then(function () {
          var svg = holder.querySelector("svg");
          if (!svg) throw new Error("nothing drawn");
          fitToFrame(svg, frame.querySelector("svg"));
          frame.replaceChildren(holder);
        });
      });
  }

  Array.prototype.forEach.call(frames, function (frame) {
    frame.setAttribute("data-live-state", "drawing");
    draw(frame).then(function () {
      frame.setAttribute("data-live-state", "drawn");
    }, function (err) {
      frame.setAttribute("data-live-state", "static");
      if (window.console) console.warn("Chart kept static:", err && err.message ? err.message : err);
    });
  });
})();
