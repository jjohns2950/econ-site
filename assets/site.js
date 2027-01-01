// The home page's big numbers, which switch the chart below them, and the charts page's topic buttons
// and search. Without JavaScript each number links to its chart, every chart is listed and the
// filters stay hidden.
(function () {
  var leads = Array.prototype.slice.call(document.querySelectorAll(".lead[data-lead]"));
  function pick(lead) {
    leads.forEach(function (other) {
      var on = other === lead, panel = document.getElementById(other.dataset.lead);
      other.toggleAttribute("data-on", on);
      other.setAttribute("aria-pressed", String(on));
      panel.hidden = !on;
      if (on) panel.dispatchEvent(new CustomEvent("econ:show", { bubbles: true })); // live.js draws it now
    });
  }
  leads.forEach(function (lead) {
    lead.setAttribute("role", "button");
    lead.setAttribute("aria-pressed", String(lead.hasAttribute("data-on")));
    lead.addEventListener("click", function (e) {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // open the chart's page in a new tab
      e.preventDefault();
      pick(lead);
    });
    lead.addEventListener("keydown", function (e) {
      if (e.key !== " ") return;
      e.preventDefault();
      pick(lead);
    });
  });

  var grid = document.getElementById("chart-grid");
  var filters = document.querySelector(".filters");
  if (!grid || !filters) return;
  filters.hidden = false;

  var input = document.getElementById("chart-search");
  var chips = Array.prototype.slice.call(filters.querySelectorAll(".chip"));
  var cards = Array.prototype.slice.call(grid.querySelectorAll(".card"));
  var none = document.getElementById("no-match");
  var params = new URLSearchParams(window.location.search);
  var topic = params.get("topic") || "";
  if (!chips.some(function (chip) { return chip.dataset.topic === topic; })) topic = "";
  // links to one series from before topics: ?series=PCEPILFE
  input.value = params.get("q") || params.get("series") || "";

  function apply() {
    var q = input.value.trim().toLowerCase();
    var shown = 0;
    cards.forEach(function (card) {
      card.hidden = !((!topic || card.dataset.topic === topic) && (!q || card.dataset.text.indexOf(q) !== -1));
      if (!card.hidden) shown++;
    });
    chips.forEach(function (chip) {
      chip.setAttribute("aria-pressed", String(chip.dataset.topic === topic));
    });
    none.hidden = shown !== 0;
    var url = new URL(window.location.href);
    url.searchParams.delete("series");
    if (topic) url.searchParams.set("topic", topic); else url.searchParams.delete("topic");
    if (q) url.searchParams.set("q", q); else url.searchParams.delete("q");
    window.history.replaceState(null, "", url);
  }

  chips.forEach(function (chip) {
    chip.addEventListener("click", function () { topic = chip.dataset.topic; apply(); });
  });
  input.addEventListener("input", apply);
  apply();
})();
