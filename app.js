// elitetrade.club 2026 P&L Dashboard
// Live data from Google Sheets via gviz CSV. Sheet must be "Anyone with the link can view".

const SHEET_ID = "1rrYVlV4-ITMt7BVG57wAgD0JA0OAC_btmCXhHF_g35E";
const SHEETS = ["January","Feb","March","April","May","June"];
const csvUrl = (sheet) => "https://docs.google.com/spreadsheets/d/" + SHEET_ID + "/gviz/tq?tqx=out:csv&sheet=" + encodeURIComponent(sheet);

const $ = (id) => document.getElementById(id);
const fmtMoney = (n) => (n === null || n === undefined || isNaN(n)) ? "—" :
  n.toLocaleString("en-US",{style:"currency",currency:"USD",maximumFractionDigits:2});
const parseMoney = (v) => {
  if (v === null || v === undefined || v === "") return 0;
  const s = String(v).replace(/[^0-9.\-]/g,"");
  const n = parseFloat(s);
  return isNaN(n) ? 0 : n;
};
const escapeHtml = (s) => String(s == null ? "" : s)
  .replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
  .replaceAll('"',"&quot;").replaceAll("'","&#39;");

const billedAmount = (r) => {
  const inv = parseMoney(r["Invoice Amount"]);
  if (inv > 0) return inv;
  return parseMoney(r["Inv Amount rcvd"] || r["Inv Amount Rcvd"]);
};
const receivedAmount = (r) => {
  const status = (r["STATUS"] || r["Status"] || "").toString().toLowerCase();
  const rcv = parseMoney(r["Inv Amount rcvd"] || r["Inv Amount Rcvd"]);
  if (rcv > 0) return rcv;
  if (status.includes("paid")) return billedAmount(r);
  return 0;
};

const STATE = {
  rows: [],
  filters: { search: "", month: "", status: "", monthChip: "" },
  sort: { key: "_month", dir: "asc" },
  chartMode: "received",
  theme: localStorage.getItem("etc-theme") || "light",
};

async function loadSheet(name){
  try{
    const res = await fetch(csvUrl(name), { cache: "no-store" });
    if(!res.ok) return [];
    const text = await res.text();
    const parsed = Papa.parse(text, { header: true, skipEmptyLines: true });
    return parsed.data.map(r => ({ ...r, _month: name }));
  }catch(e){ console.warn("Failed to load", name, e); return []; }
}
function normalizeKeys(row){
  const out = { _month: row._month };
  for(const k of Object.keys(row)){ if(!k) continue; out[k.trim()] = row[k]; }
  return out;
}
function isRealInvoice(row){
  const id = (row["Invoice ID"] || "").toString().trim();
  const affiliate = (row["Affiliate Name"] || "").toString().trim();
  const company = (row["Company"] || "").toString().trim();
  const inv = parseMoney(row["Invoice Amount"]);
  const rcv = parseMoney(row["Inv Amount rcvd"] || row["Inv Amount Rcvd"]);
  if(/^total/i.test(id) || /^total/i.test(affiliate)) return false;
  if(!id && !affiliate && !company && inv === 0 && rcv === 0) return false;
  return true;
}
async function loadAll(){
  setLoading(true);
  const lists = await Promise.all(SHEETS.map(loadSheet));
  let rows = lists.flat().map(normalizeKeys).filter(isRealInvoice);
  const seen = new Set();
  rows = rows.filter(r => {
    const key = [r._month, r["Invoice ID"], r["Affiliate Name"], r["Invoice Amount"], r["Inv Amount rcvd"]].join("|");
    if(seen.has(key)) return false;
    seen.add(key); return true;
  });
  STATE.rows = rows;
  buildFilterOptions();
  render();
  setLoading(false);
  $("last-updated").textContent = "Updated " + new Date().toLocaleTimeString();
}
function setLoading(b){ const d = $("status-dot"); if(d) d.style.background = b ? "var(--warn)" : "var(--success)"; }

function statusClass(s){
  const t = (s||"").toLowerCase();
  if(t.includes("paid")) return "pill-paid";
  if(t.includes("unpaid") || t.includes("overdue")) return "pill-unpaid";
  if(t.includes("pending") || t.includes("no final")) return "pill-pending";
  return "pill-other";
}
function filteredRows(){
  const { search, month, status, monthChip } = STATE.filters;
  const q = search.toLowerCase();
  return STATE.rows.filter(r => {
    if(month && r._month !== month) return false;
    if(monthChip && r._month !== monthChip) return false;
    if(status){
      const s = (r["STATUS"] || r["Status"] || "").toLowerCase();
      if(!s.includes(status.toLowerCase())) return false;
    }
    if(!q) return true;
    return Object.values(r).some(v => (v || "").toString().toLowerCase().includes(q));
  });
}
function sortRows(rows){
  const { key, dir } = STATE.sort;
  const mul = dir === "asc" ? 1 : -1;
  const monthIdx = m => SHEETS.indexOf(m);
  return [...rows].sort((a,b) => {
    let av, bv;
    switch(key){
      case "_month": av = monthIdx(a._month); bv = monthIdx(b._month); break;
      case "billed": av = billedAmount(a); bv = billedAmount(b); break;
      case "received": av = receivedAmount(a); bv = receivedAmount(b); break;
      default: av = (a[key] || "").toString().toLowerCase(); bv = (b[key] || "").toString().toLowerCase();
    }
    if(av < bv) return -1 * mul; if(av > bv) return 1 * mul; return 0;
  });
}
function buildFilterOptions(){
  const monthSel = $("month-filter");
  monthSel.innerHTML = '<option value="">All months</option>' + SHEETS.map(m => "<option value='" + m + "'>" + m + "</option>").join("");
  const chips = $("month-chips");
  chips.innerHTML = '<button class="chip is-active" data-month="">All</button>' + SHEETS.map(m => '<button class="chip" data-month="' + m + '">' + m + '</button>').join("");
  chips.querySelectorAll(".chip").forEach(b => b.addEventListener("click", () => {
    chips.querySelectorAll(".chip").forEach(c => c.classList.remove("is-active"));
    b.classList.add("is-active");
    STATE.filters.monthChip = b.dataset.month;
    render();
  }));
}

function computeKpis(rows){
  let billed = 0, received = 0;
  rows.forEach(r => { billed += billedAmount(r); received += receivedAmount(r); });
  const outstanding = Math.max(0, billed - received);
  const ratePct = billed > 0 ? Math.min(100, (received / billed) * 100) : 0;
  return { billed, received, outstanding, ratePct };
}
function renderKpis(rows){
  const { billed, received, outstanding, ratePct } = computeKpis(rows);
  $("kpi-invoiced").textContent = fmtMoney(billed);
  $("kpi-received").textContent = fmtMoney(received);
  $("kpi-outstanding").textContent = fmtMoney(outstanding);
  $("kpi-rate").textContent = ratePct.toFixed(1) + "%";
  $("kpi-rate-bar").style.width = ratePct + "%";
}

// ---------- Monthly breakdown table ----------
function renderMonthly(){
  // Always show all 6 months regardless of filters (so user always sees the full year)
  // But respect the search filter so it stays useful.
  const baseRows = STATE.rows.filter(r => {
    const q = STATE.filters.search.toLowerCase();
    if(!q) return true;
    return Object.values(r).some(v => (v || "").toString().toLowerCase().includes(q));
  });
  const monthlyAgg = {};
  SHEETS.forEach(m => monthlyAgg[m] = { count: 0, billed: 0, received: 0 });
  baseRows.forEach(r => {
    if(!monthlyAgg[r._month]) return;
    monthlyAgg[r._month].count += 1;
    monthlyAgg[r._month].billed += billedAmount(r);
    monthlyAgg[r._month].received += receivedAmount(r);
  });

  const tbody = document.querySelector("#monthly-table tbody");
  let totalCount = 0, totalBilled = 0, totalReceived = 0;
  tbody.innerHTML = SHEETS.map(m => {
    const a = monthlyAgg[m];
    const outstanding = Math.max(0, a.billed - a.received);
    const rate = a.billed > 0 ? Math.min(100, (a.received / a.billed) * 100) : 0;
    totalCount += a.count; totalBilled += a.billed; totalReceived += a.received;
    return "<tr>" +
      "<td><strong>" + m + "</strong></td>" +
      "<td class='num'>" + a.count + "</td>" +
      "<td class='num'>" + fmtMoney(a.billed) + "</td>" +
      "<td class='num'>" + fmtMoney(a.received) + "</td>" +
      "<td class='num'>" + fmtMoney(outstanding) + "</td>" +
      "<td><div class='rate-cell'><span class='rate-pct'>" + rate.toFixed(1) + "%</span>" +
        "<div class='progress progress-sm'><div class='progress-bar' style='width:" + rate + "%'></div></div></div></td>" +
    "</tr>";
  }).join("");

  const totalOutstanding = Math.max(0, totalBilled - totalReceived);
  const totalRate = totalBilled > 0 ? Math.min(100, (totalReceived / totalBilled) * 100) : 0;
  document.querySelector("#monthly-table tfoot").innerHTML = "<tr>" +
    "<td><strong>Year to Date</strong></td>" +
    "<td class='num'>" + totalCount + "</td>" +
    "<td class='num'>" + fmtMoney(totalBilled) + "</td>" +
    "<td class='num'>" + fmtMoney(totalReceived) + "</td>" +
    "<td class='num'>" + fmtMoney(totalOutstanding) + "</td>" +
    "<td><div class='rate-cell'><span class='rate-pct'>" + totalRate.toFixed(1) + "%</span>" +
      "<div class='progress progress-sm'><div class='progress-bar' style='width:" + totalRate + "%'></div></div></div></td>" +
  "</tr>";
}

// ---------- Invoices table ----------
const COLUMNS = [
  { key: "_month",         label: "Month" },
  { key: "Invoice ID",     label: "Invoice ID" },
  { key: "Inv Date",       label: "Date" },
  { key: "Company",        label: "Company" },
  { key: "Affiliate Name", label: "Affiliate" },
  { key: "billed",         label: "Billed", num: true },
  { key: "received",       label: "Received", num: true },
  { key: "STATUS",         label: "Status" },
];
function renderTable(rows){
  const thead = document.querySelector("#invoices thead");
  const sortKey = STATE.sort.key, dir = STATE.sort.dir;
  thead.innerHTML = "<tr>" + COLUMNS.map(c => {
    const ind = (c.key === sortKey) ? '<span class="sort-ind">' + (dir === "asc" ? "▲" : "▼") + '</span>' : "";
    return "<th data-key='" + c.key + "' class='" + (c.num ? "num" : "") + "'>" + c.label + ind + "</th>";
  }).join("") + "</tr>";
  thead.querySelectorAll("th").forEach(th => th.addEventListener("click", () => {
    const k = th.dataset.key;
    if(STATE.sort.key === k){ STATE.sort.dir = STATE.sort.dir === "asc" ? "desc" : "asc"; }
    else { STATE.sort.key = k; STATE.sort.dir = "asc"; }
    render();
  }));

  const tbody = document.querySelector("#invoices tbody");
  if(rows.length === 0){
    tbody.innerHTML = ""; $("empty-state").hidden = false;
  } else {
    $("empty-state").hidden = true;
    tbody.innerHTML = rows.map(r => {
      const status = r["STATUS"] || r["Status"] || "";
      return "<tr>" +
        "<td>" + escapeHtml(r._month) + "</td>" +
        "<td>" + escapeHtml(r["Invoice ID"]) + "</td>" +
        "<td>" + escapeHtml(r["Inv Date"]) + "</td>" +
        "<td>" + escapeHtml(r["Company"]) + "</td>" +
        "<td>" + escapeHtml(r["Affiliate Name"]) + "</td>" +
        "<td class='num'>" + fmtMoney(billedAmount(r)) + "</td>" +
        "<td class='num'>" + fmtMoney(receivedAmount(r)) + "</td>" +
        "<td>" + (status ? "<span class='pill " + statusClass(status) + "'>" + escapeHtml(status) + "</span>" : "") + "</td>" +
        "</tr>";
    }).join("");
  }
  const { billed, received } = computeKpis(rows);
  document.querySelector("#invoices tfoot").innerHTML = "<tr>" +
    "<td colspan='5'>Total (" + rows.length + " invoice" + (rows.length === 1 ? "" : "s") + ")</td>" +
    "<td class='num'>" + fmtMoney(billed) + "</td>" +
    "<td class='num'>" + fmtMoney(received) + "</td>" +
    "<td></td></tr>";
}

let monthChart, statusChart;
function renderCharts(rows){
  const byMonth = {};
  SHEETS.forEach(m => byMonth[m] = { billed: 0, received: 0 });
  rows.forEach(r => {
    const m = r._month; if(!byMonth[m]) return;
    byMonth[m].billed += billedAmount(r);
    byMonth[m].received += receivedAmount(r);
  });
  const mode = STATE.chartMode;
  const data = SHEETS.map(m => {
    if(mode === "received") return byMonth[m].received;
    if(mode === "invoiced") return byMonth[m].billed;
    return Math.max(0, byMonth[m].billed - byMonth[m].received);
  });
  const inkMuted = getComputedStyle(document.body).getPropertyValue("--muted").trim() || "#6b6b7b";
  const lineColor = getComputedStyle(document.body).getPropertyValue("--line").trim() || "#ece4d2";
  const primary = getComputedStyle(document.body).getPropertyValue("--primary").trim() || "#4a36ec";
  if(monthChart) monthChart.destroy();
  monthChart = new Chart(document.getElementById("monthChart"), {
    type: "bar",
    data: { labels: SHEETS, datasets: [{
      label: mode.charAt(0).toUpperCase()+mode.slice(1),
      data, backgroundColor: primary, borderRadius: 8, maxBarThickness: 56,
    }]},
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => fmtMoney(c.parsed.y) } } },
      scales: {
        y: { ticks: { color: inkMuted, callback: v => "$" + Number(v).toLocaleString() }, grid: { color: lineColor } },
        x: { ticks: { color: inkMuted }, grid: { display: false } }
      }
    }
  });
  const statusTotals = {};
  rows.forEach(r => {
    const s = (r["STATUS"] || r["Status"] || "Unknown").toString().trim() || "Unknown";
    statusTotals[s] = (statusTotals[s] || 0) + billedAmount(r);
  });
  if(statusChart) statusChart.destroy();
  const palette = [primary, "#ffd84d", "#2ecc71", "#ef4444", "#f59e0b", "#38bdf8"];
  statusChart = new Chart(document.getElementById("statusChart"), {
    type: "doughnut",
    data: { labels: Object.keys(statusTotals), datasets: [{ data: Object.values(statusTotals), backgroundColor: palette, borderWidth: 0 }] },
    options: {
      responsive: true, maintainAspectRatio: false, cutout: "62%",
      plugins: {
        legend: { position: "bottom", labels: { color: inkMuted, boxWidth: 10 } },
        tooltip: { callbacks: { label: c => c.label + ": " + fmtMoney(c.parsed) } }
      }
    }
  });
}

function render(){
  const rows = sortRows(filteredRows());
  renderKpis(rows);
  renderMonthly();
  renderTable(rows);
  renderCharts(rows);
}

function exportCsv(){
  const rows = sortRows(filteredRows());
  const headers = ["Month","Invoice ID","Inv Date","Company","Affiliate Name","Billed","Received","STATUS"];
  const csv = [headers.join(",")].concat(rows.map(r => [
    r._month, r["Invoice ID"], r["Inv Date"], r["Company"], r["Affiliate Name"],
    billedAmount(r), receivedAmount(r), r["STATUS"] || r["Status"] || ""
  ].map(v => '"' + String(v == null ? "" : v).replaceAll('"','""') + '"').join(","))).join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = "etc2026-invoices-" + new Date().toISOString().slice(0,10) + ".csv";
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

function applyTheme(){
  document.documentElement.dataset.theme = STATE.theme;
  const btn = $("theme-toggle");
  if(btn) btn.textContent = STATE.theme === "dark" ? "☀️" : "🌙";
}

function wire(){
  $("search").addEventListener("input", (e) => { STATE.filters.search = e.target.value; render(); });
  $("month-filter").addEventListener("change", (e) => { STATE.filters.month = e.target.value; render(); });
  document.querySelectorAll("#status-tabs .tab").forEach(t => t.addEventListener("click", () => {
    document.querySelectorAll("#status-tabs .tab").forEach(x => x.classList.remove("is-active"));
    t.classList.add("is-active");
    STATE.filters.status = t.dataset.status || ""; render();
  }));
  document.querySelectorAll("#chart-mode .chip").forEach(c => c.addEventListener("click", () => {
    document.querySelectorAll("#chart-mode .chip").forEach(x => x.classList.remove("is-active"));
    c.classList.add("is-active");
    STATE.chartMode = c.dataset.mode;
    renderCharts(sortRows(filteredRows()));
  }));
  $("refresh").addEventListener("click", loadAll);
  $("export-csv").addEventListener("click", exportCsv);
  $("theme-toggle").addEventListener("click", () => {
    STATE.theme = STATE.theme === "dark" ? "light" : "dark";
    localStorage.setItem("etc-theme", STATE.theme);
    applyTheme(); render();
  });
}

applyTheme();
wire();
loadAll();
setInterval(loadAll, 5 * 60 * 1000);
