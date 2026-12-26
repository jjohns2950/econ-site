// The Inflation page's four rates, which choose the measure in the chart, and the buttons that choose
// what the chart shows of it. Without JavaScript each rate links to its chart's own page.
(function () {
  "use strict";
  const leads = [...document.querySelectorAll(".pace-lead")], panels = [...document.querySelectorAll(".pace-panel")];
  const views = document.querySelector(".pace-views"), chips = [...views.querySelectorAll("button")];
  if (!leads.length) return;
  const find = (measure, view) => panels.find((p) => p.dataset.measure === measure && p.dataset.view === view);
  let measure = leads[0].id, view = panels[0].dataset.view;

  function show() {
    const panel = find(measure, view) || panels.find((p) => p.dataset.measure === measure);
    leads.forEach((l) => {
      l.toggleAttribute("data-on", l.id === measure);
      l.setAttribute("aria-pressed", String(l.id === measure));
    });
    chips.forEach((c) => {
      c.setAttribute("aria-pressed", String(c.dataset.view === panel.dataset.view));
      c.disabled = !find(measure, c.dataset.view);
    });
    panels.forEach((p) => { p.hidden = p !== panel; });
    panel.dispatchEvent(new CustomEvent("econ:show", { bubbles: true })); // live.js draws it now
  }

  leads.forEach((lead) => {
    lead.setAttribute("role", "button");
    const pick = (e) => { e.preventDefault(); measure = lead.id; show(); };
    lead.addEventListener("click", (e) => { if (!(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) pick(e); });
    lead.addEventListener("keydown", (e) => { if (e.key === " ") pick(e); });
  });
  views.addEventListener("click", (e) => {
    const chip = e.target.closest("button");
    if (chip) { view = chip.dataset.view; show(); }
  });
  // links to one measure, such as inflation/#CPILFESL
  function fromLink() {
    const lead = leads.find((l) => l.id === location.hash.slice(1));
    if (lead) measure = lead.id;
    show();
  }
  addEventListener("hashchange", fromLink);
  views.hidden = false;
  fromLink();
})();
