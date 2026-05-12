// === ETC 2026 P&L Dashboard ===
// Pulls live data from the Google Sheet via gviz CSV (requires sheet sharing = Anyone with link can view).
const SHEET_ID = "1rrYVlV4-ITMt7BVG57wAgD0JA0OAC_btmCXhHF_g35E";
const SHEETS = ["January","Feb","March","April","May","June"];
const csvUrl = (sheet) => `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheet)}`;

const fmtMoney = (n) => (isNaN(n)||n===null) ? "—" : n.toLocaleString("en-US",{style:"currency",currency:"USD",maximumFractionDigits:2});
const parseMoney = (v) => {
    if (v === null || v === undefined || v === "") return 0;
    const s = String(v).replace(/[^0-9.\-]/g,"");
    const n = parseFloat(s);
    return isNaN(n) ? 0 : n;
};

let ALL = [];
let monthChart, statusChart;

async function loadSheet(name){
    try{
          const res = await fetch(csvUrl(name), {cache:"no-store"});
          if(!res.ok) return [];
          const text = await res.text();
          const parsed = Papa.parse(text,{header:true,skipEmptyLines:true});
          return parsed.data.map(r => ({...r, _month:name}));
    }catch(e){console.warn("Failed",name,e);return []}
}

async function loadAll(){
    const lists = await Promise.all(SHEETS.map(loadSheet));
    ALL = lists.flat().filter(r => {
          const keys = Object.keys(r);
          return keys.some(k => (r[k]||"").toString().trim().length > 0);
    });
    render();
    document.getElementById("last-updated").textContent = "updated " + new Date().toLocaleString();
}

function statusClass(s){
    const t = (s||"").toLowerCase();
    if(t.includes("paid")) return "pill-paid";
    if(t.includes("unpaid")||t.includes("overdue")) return "pill-unpaid";
    if(t.includes("pending")||t.includes("no final")) return "pill-pending";
    return "pill-other";
}

function getCol(row, names){
    for(const n of names){
          const k = Object.keys(row).find(k => k && k.toLowerCase().trim() === n.toLowerCase());
          if(k) return row[k];
    }
    return "";
}

function render(){
    const q = document.getElementById("search").value.toLowerCase();
    const mFilter = document.getElementById("month-filter").value;
    const sFilter = document.getElementById("status-filter").value;

  const rows = ALL.filter(r => {
        if(mFilter && r._month !== mFilter) return false;
        const status = getCol(r,["STATUS","Status"]);
        if(sFilter && status !== sFilter) return false;
        if(!q) return true;
        return Object.values(r).some(v => (v||"").toString().toLowerCase().includes(q));
  });

  let invoiced=0, received=0;
    rows.forEach(r => {
          invoiced += parseMoney(getCol(r,["Invoice Amount"]));
          received += parseMoney(getCol(r,["Inv Amount rcvd","Inv Amount Rcvd"]));
    });
    const outstanding = invoiced - received;
    const rate = invoiced > 0 ? (received/invoiced*100) : 0;

  document.getElementById("kpi-invoiced").textContent = fmtMoney(invoiced);
    document.getElementById("kpi-received").textContent = fmtMoney(received);
    document.getElementById("kpi-outstanding").textContent = fmtMoney(outstanding);
    document.getElementById("kpi-rate").textContent = rate.toFixed(1) + "%";

  // table
  const headers = ["Month","Invoice ID","Inv Date","Company","Affiliate Name","Invoice Amount","Inv Amount rcvd","STATUS","Notes"];
    const thead = document.querySelector("#invoices thead");
    thead.innerHTML = "<tr>" + headers.map(h => `<th>${h}</th>`).join("") + "</tr>";
    const tbody = document.querySelector("#invoices tbody");
    tbody.innerHTML = rows.map(r => {
          const status = getCol(r,["STATUS","Status"]);
          const notesKey = Object.keys(r).find(k => k && !["Invoice ID","Inv Date","Company","Affiliate Name","Invoice Amount","Inv Amount rcvd","STATUS","_month"].includes(k));
          const notes = notesKey ? (r[notesKey]||"") : "";
          return `<tr>
                <td>${r._month}</td>
                      <td>${getCol(r,["Invoice ID"])}</td>
                            <td>${getCol(r,["Inv Date"])}</td>
                                  <td>${getCol(r,["Company"])}</td>
                                        <td>${getCol(r,["Affiliate Name"])}</td>
                                              <td class="num">${fmtMoney(parseMoney(getCol(r,["Invoice Amount"])))}</td>
                                                    <td class="num">${fmtMoney(parseMoney(getCol(r,["Inv Amount rcvd","Inv Amount Rcvd"])))}</td>
                                                          <td>${status?`<span class="pill ${statusClass(status)}">${status}</span>`:""}</td>
                                                                <td>${notes}</td>
                                                                    </tr>`;
    }).join("");

  // filter options
  const monthSel = document.getElementById("month-filter");
    if(monthSel.options.length <= 1){
          SHEETS.forEach(m => { const o=document.createElement("option"); o.value=m; o.textContent=m; monthSel.appendChild(o); });
    }
    const statusSel = document.getElementById("status-filter");
    const statuses = [...new Set(ALL.map(r => getCol(r,["STATUS","Status"])).filter(Boolean))];
    if(statusSel.options.length <= 1){
          statuses.forEach(s => { const o=document.createElement("option"); o.value=s; o.textContent=s; statusSel.appendChild(o); });
    }

  drawCharts(rows);
}

function drawCharts(rows){
    const byMonth = {};
    SHEETS.forEach(m => byMonth[m] = 0);
    rows.forEach(r => { byMonth[r._month] = (byMonth[r._month]||0) + parseMoney(getCol(r,["Inv Amount rcvd","Inv Amount Rcvd"])); });

  if(monthChart) monthChart.destroy();
    monthChart = new Chart(document.getElementById("monthChart"),{
          type:"bar",
          data:{labels:SHEETS,datasets:[{label:"Received",data:SHEETS.map(m=>byMonth[m]),backgroundColor:"#22c55e"}]},
          options:{responsive:true,plugins:{legend:{display:false}},scales:{y:{ticks:{color:"#94a3b8",callback:v=>"$"+v.toLocaleString()},grid:{color:"#334155"}},x:{ticks:{color:"#94a3b8"},grid:{color:"#334155"}}}}
    });

  const statusTotals = {};
    rows.forEach(r => {
          const s = getCol(r,["STATUS","Status"]) || "Unknown";
          statusTotals[s] = (statusTotals[s]||0) + parseMoney(getCol(r,["Invoice Amount"]));
    });
    if(statusChart) statusChart.destroy();
    const palette = ["#22c55e","#ef4444","#f59e0b","#38bdf8","#a78bfa","#f472b6"];
    statusChart = new Chart(document.getElementById("statusChart"),{
          type:"doughnut",
          data:{labels:Object.keys(statusTotals),datasets:[{data:Object.values(statusTotals),backgroundColor:palette}]},
          options:{responsive:true,plugins:{legend:{position:"bottom",labels:{color:"#e2e8f0"}}}}
    });
}

document.getElementById("search").addEventListener("input", render);
document.getElementById("month-filter").addEventListener("change", render);
document.getElementById("status-filter").addEventListener("change", render);
document.getElementById("refresh").addEventListener("click", loadAll);

loadAll();
setInterval(loadAll, 5*60*1000); // auto-refresh every 5 minutes
