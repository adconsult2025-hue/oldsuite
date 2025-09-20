// Minimal state & helpers
const $ = (q, el=document) => el.querySelector(q);
const $$ = (q, el=document) => [...el.querySelectorAll(q)];
const storageKey = "contracts.templates.v1";
const phKey = "contracts.placeholders.v1";
const dataKey = "contracts.data.v1";

const identity = window.CERTOUSER_IDENTITY || { role: "Viewer", email: "" };
const roleBadge = $("#roleBadge");
roleBadge.textContent = `role: ${identity.role}`;

const isSuperAdmin = identity.role === "SuperAdmin";
const isAdmin = isSuperAdmin || identity.role === "Admin";

// Role gating
$$(".superadmin-only").forEach(btn => btn.style.display = isSuperAdmin ? "" : "none");

// In-memory registry
let templates = loadTemplates();
let placeholders = loadPlaceholders();// === Loader da registry Netlify → popola templates[] con il modello scelto ===
window.loadRegistryModel = async function(modelId){
  try {
    const reg = await fetch('/data/models/contracts/models.json', {cache:'no-store'});
    if(!reg.ok) throw new Error('registry not reachable');
    const json = await reg.json();
    const models = (json && json.models) ? json.models : [];
    const m = models.find(x => x.id === modelId) || models[0];
    if(!m) { alert('Nessun modello nel registry'); return; }
    const htmlUrl = m.files?.html;
    if(!htmlUrl){ alert('Il modello non ha il file HTML'); return; }
    const res = await fetch(htmlUrl, {cache:'no-store'});
    if(!res.ok) { alert('Impossibile leggere il template HTML'); return; }
    const html = await res.text();

    // Rimpiazzo completo dei templates in memoria e anteprima
    templates = [{ name: m.name || m.id, code: (m.id||'MODEL').toUpperCase(), desc: 'Registry', html }];
    currentTemplateIndex = 0;
    renderTemplateList();
    generate('preview');
  } catch(e){
    console.error('loadRegistryModel error', e);
    alert('Errore nel caricamento del modello dal registry.');
  }
};

renderTemplateList();
renderPlaceholders();

// Buttons
$("#btnNewTemplate").addEventListener("click", () => openEditor());
$("#btnExportPack").addEventListener("click", exportPack);
$("#btnSavePlaceholders").addEventListener("click", savePlaceholders);
$("#btnResetPlaceholders").addEventListener("click", () => { placeholders = defaultPlaceholders(); renderPlaceholders(); savePlaceholders(); });
$("#btnPreview").addEventListener("click", () => generate("preview"));
$("#btnPrint").addEventListener("click", () => generate("print"));
$("#btnDownloadHtml").addEventListener("click", () => generate("download"));

$("#inputImportHtml").addEventListener("change", importHtmlFile);
$("#inputImportJson").addEventListener("change", importJsonFile);

// Data form persistence
const dataForm = $("#dataForm");
const savedData = JSON.parse(localStorage.getItem(dataKey) || "{}");
for (const [k,v] of Object.entries(savedData)) {
  const input = dataForm.querySelector(`[name="${k}"]`);
  if (input) input.value = v;
}
dataForm.addEventListener("input", () => {
  const obj = Object.fromEntries(new FormData(dataForm).entries());
  localStorage.setItem(dataKey, JSON.stringify(obj));
});

function defaultPlaceholders() {
  return {
    CER_NAME: "CER Ponte Grande",
    CER_CF: "",
    CER_PEC: "",
    CER_ADDRESS: "",
    CER_COMUNE: "",
    CER_PROV: "FR",
    CER_CAP: "03100",
    CABINA_PRIMARIA: "AC001E00420",
    POD_CER: "",
    DATA_COSTITUZIONE: new Date().toISOString().slice(0,10),
    PRODUTTORE_MAX55: "55",
    PROSUMER_MAX50: "50",
    CTUSER_QUOTA_15: "15",
    RIPARTO_RESIDUALE_CONSUMER: "30",
    VT_LORDO_BASE: "0.132",
    QS_15_FLAG: "SI",
    TRADER_RAGIONE_SOCIALE: "OMNIA ENERGIA S.p.A.",
    TRADER_PIVA: "",
    REFERENTE_NOME: "David Azzellino",
    REFERENTE_EMAIL: "commerciale@certouser.it",
    REFERENTE_TEL: "339.2005379",
  };
}
function loadPlaceholders(){
  try { return JSON.parse(localStorage.getItem(phKey)) || defaultPlaceholders(); }
  catch(_) { return defaultPlaceholders(); }
}
function savePlaceholders(){
  localStorage.setItem(phKey, JSON.stringify(placeholders));
  alert("Placeholders salvati.");
}
function renderPlaceholders(){
  const cont = $("#placeholdersForm");
  cont.innerHTML = "";
  Object.keys(placeholders).forEach(k => {
    const row = document.createElement("div");
    row.className = "ph-row";
    row.innerHTML = `<label>${k}</label><input value="${placeholders[k]??""}" data-k="${k}">`;
    cont.appendChild(row);
  });
  cont.addEventListener("input", e => {
    if (e.target.matches("input[data-k]")) {
      placeholders[e.target.dataset.k] = e.target.value;
    }
  }, { once:true });
}

function loadTemplates(){
  try {
    const local = JSON.parse(localStorage.getItem(storageKey) || "[]");
    if (local.length) return local;
  } catch(e){}
  // Fallback to built-in
  return builtinTemplates();
}
function saveTemplates(){
  localStorage.setItem(storageKey, JSON.stringify(templates));
}
function builtinTemplates(){
  // minimal seed; html content is in external files but we embed small samples here for safety
  return [
    {
      code: "SERVIZI_CER_CTUSER",
      name: "Contratto di Servizi CER ↔ CER TO USER",
      desc: "Accordo servizi gestione CER, non vessatorio, conforme principi GSE/ARERA.",
      html: STARTER_HTML_SERVIZI
    },
    {
      code: "ADESIONE_PROSUMER",
      name: "Adesione Prosumer alla CER",
      desc: "Adesione con riparti e obblighi documentali.",
      html: STARTER_HTML_PROSUMER
    },
    {
      code: "STATUTO_BASE",
      name: "Statuto CER — Canovaccio",
      desc: "Bozza compatibile con riparti indicati; da adattare a forma associativa.",
      html: STARTER_HTML_STATUTO
    },
  ];
}
function renderTemplateList(){
  const ul = $("#templateList");
  ul.innerHTML = "";
  templates.forEach((t, idx) => {
    const li = document.createElement("li");
    li.className = "template-item";
    li.innerHTML = `
      <div class="meta">
        <div class="name">${t.name}</div>
        <div class="code">${t.code}</div>
        <div class="desc">${t.desc || ""}</div>
      </div>
      <div class="actions">
        ${isAdmin ? `<button class="btn" data-act="use" data-i="${idx}">Usa</button>` : ""}
        ${isSuperAdmin ? `<button class="btn btn-secondary" data-act="edit" data-i="${idx}">Modifica</button>` : ""}
      </div>
    `;
    ul.appendChild(li);
  });
  ul.onclick = (e)=>{
    const btn = e.target.closest("button[data-act]");
    if (!btn) return;
    const i = +btn.dataset.i;
    if (btn.dataset.act === "use") {
      selectTemplate(i);
    } else if (btn.dataset.act === "edit") {
      openEditor(templates[i], i);
    }
  };
}
let currentTemplateIndex = 0;
function selectTemplate(i){
  currentTemplateIndex = i;
  generate("preview");
  alert(`Selezionato: ${templates[i].name}`);
}

function openEditor(data={}, index=null){
  if (!isSuperAdmin) return alert("Solo SuperAdmin.");
  const tpl = $("#templateEditorTpl").content.cloneNode(true);
  document.body.appendChild(tpl);
  const dlg = $(".editor-backdrop");
  $("#btnCloseEditor").onclick = ()=> dlg.remove();
  $("#btnDeleteTpl").style.display = index===null ? "none" : "";
  $("#editorTitle").textContent = index===null ? "Nuovo modello" : "Modifica modello";
  $("#tplName").value = data.name || "";
  $("#tplCode").value = data.code || "";
  $("#tplDesc").value = data.desc || "";
  $("#tplHtml").value = data.html || "";
  $("#btnSaveTpl").onclick = ()=> {
    const obj = {
      name: $("#tplName").value.trim(),
      code: $("#tplCode").value.trim().toUpperCase().replace(/\s+/g,"_"),
      desc: $("#tplDesc").value.trim(),
      html: $("#tplHtml").value
    };
    if (!obj.name || !obj.code) return alert("Nome e codice sono obbligatori.");
    if (index===null) templates.push(obj); else templates[index]=obj;
    saveTemplates(); renderTemplateList(); dlg.remove();
  };
  $("#btnDeleteTpl").onclick = ()=> {
    if (!confirm("Eliminare il modello?")) return;
    templates.splice(index,1); saveTemplates(); renderTemplateList(); dlg.remove();
  };
}

function mapData(){
  // merge placeholders defaults with current form values
  const d = {...placeholders};
  const cur = Object.fromEntries(new FormData($("#dataForm")).entries());
  return {...d, ...cur};
}

function applyTemplate(html, data){
  return html.replace(/\{\{(\w+)\}\}/g, (_,k)=> (data[k] ?? ""));
}

function generate(mode){
  const t = templates[currentTemplateIndex];
  if (!t) return alert("Nessun modello selezionato.");
  const data = mapData();
  const filled = applyTemplate(t.html, data);
  // Preview
  const ifr = $("#previewFrame");
  const doc = ifr.contentDocument || ifr.contentWindow.document;
  doc.open();
  doc.write(filled);
  doc.close();
  if (mode === "print") {
    ifr.contentWindow.focus();
    ifr.contentWindow.print();
  } else if (mode === "download") {
    const blob = new Blob([filled], {type:"text/html"});
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${t.code}_${data.CER_NAME||"CER"}.html`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
}

// Import / Export
async function importHtmlFile(e){
  if (!isSuperAdmin) return alert("Solo SuperAdmin.");
  const file = e.target.files[0]; if (!file) return;
  const text = await file.text();
  const name = prompt("Nome modello:", file.name.replace(/\.html?$/i,""));
  const code = prompt("Codice modello (unico):", name.toUpperCase().replace(/\W+/g,"_"));
  templates.push({ name, code, desc: "Import HTML", html: text });
  saveTemplates(); renderTemplateList();
  e.target.value = "";
}
async function importJsonFile(e){
  if (!isSuperAdmin) return alert("Solo SuperAdmin.");
  const file = e.target.files[0]; if (!file) return;
  const text = await file.text();
  try {
    const pack = JSON.parse(text);
    if (Array.isArray(pack.templates)) {
      templates = pack.templates; saveTemplates(); renderTemplateList();
      if (pack.placeholders) { placeholders = pack.placeholders; savePlaceholders(); renderPlaceholders(); }
      alert("Pacchetto importato.");
    } else {
      alert("JSON non valido.");
    }
  } catch(err){
    alert("Errore lettura JSON.");
  }
  e.target.value = "";
}
function exportPack(){
  const pack = { templates, placeholders };
  const blob = new Blob([JSON.stringify(pack,null,2)], { type:"application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "contracts_templates_pack.json";
  a.click();
  URL.revokeObjectURL(a.href);
}

// Starter template HTML (inline)
const STARTER_HTML_SERVIZI = `<!doctype html>
<html><head><meta charset="utf-8"><title>Contratto Servizi CER</title>
<style>
  body{font:12pt/1.4 'Times New Roman',serif;padding:18mm;color:#111}
  h1,h2{margin:0 0 8pt} h1{font-size:16pt;text-align:center}
  .muted{color:#555} .box{border:1px solid #000;padding:8pt;margin:6pt 0}
  .sig{margin-top:24pt;display:flex;justify-content:space-between}
  @page{size:A4;margin:18mm}
</style></head>
<body>
  <h1>Contratto di Servizi per la Gestione della Comunità Energetica Rinnovabile</h1>
  <p class="muted">Tra:</p>
  <div class="box">
    <b>CER denominata "{{CER_NAME}}"</b>, CF/P.IVA {{CER_CF}}, con sede in {{CER_ADDRESS}}, {{CER_CAP}} {{CER_COMUNE}} ({{CER_PROV}}), PEC: {{CER_PEC}} — di seguito "CER".
  </div>
  <p class="muted">e</p>
  <div class="box">
    <b>CER TO USER</b> (il "Gestore"), nella persona del referente {{REFERENTE_NOME}} ({{REFERENTE_EMAIL}} — {{REFERENTE_TEL}}).
  </div>

  <h2>Premesse</h2>
  <ol>
    <li>La CER è istituita ai sensi della normativa italiana vigente (DM 7/12/2023, ARERA 727/2022/R/eel e ss.mm.).</li>
    <li>Le parti intendono disciplinare i servizi di gestione operativa, amministrativa, tecnica e di compliance GSE/ARERA.</li>
  </ol>

  <h2>Art. 1 — Oggetto</h2>
  <p>Il Gestore eroga servizi per: i) costituzione/tenuta anagrafiche CER e partecipanti; ii) mappatura POD↔Cabina Primaria ({{CABINA_PRIMARIA}}); iii) riparti energia condivisa e calcolo corrispettivi; iv) adempimenti e portale GSE; v) rendicontazione e reportistica; vi) contrattualistica e aggiornamenti normativi; vii) interfaccia con Trader {{TRADER_RAGIONE_SOCIALE}} (P.IVA {{TRADER_PIVA}}) per cessione eccedenze/sconti in fattura dei riparti.</p>

  <h2>Art. 2 — Corrispettivi</h2>
  <p>La CER riconosce al Gestore un compenso composto da: (a) quota fissa annua per servizi di piattaforma e segreteria; (b) quota variabile collegata ai volumi di energia condivisa e al valore unitario VT lordo (base {{VT_LORDO_BASE}} €/kWh), con riserva di conguaglio in base ai dati GSE.</p>
  <p>Il modello di riparto economico è coerente con i limiti interni deliberati: Produttore max {{PRODUTTORE_MAX55}}%, Prosumer max {{PROSUMER_MAX50}}%, quota Gestore (CER TO USER) {{CTUSER_QUOTA_15}}% su VT lordo {{VT_LORDO_BASE}} ({{QS_15_FLAG}}), residuo ai consumer pari a {{RIPARTO_RESIDUALE_CONSUMER}}% tramite CER.</p>

  <h2>Art. 3 — Durata</h2>
  <p>Durata 60 mesi con rinnovo tacito annuale salvo disdetta con preavviso 60 giorni.</p>

  <h2>Art. 4 — Obblighi del Gestore</h2>
  <ul>
    <li>Manutenzione e hosting della piattaforma CERtoUSER Suite; assistenza all'uso.</li>
    <li>Aggiornamento normativo e adeguamento delle procedure di calcolo ai provvedimenti GSE/ARERA.</li>
    <li>Rendicontazione mensile e pagamento trimestrale delle spettanze, se del caso.</li>
  </ul>

  <h2>Art. 5 — Obblighi della CER</h2>
  <ul>
    <li>Conferire dati e documenti veritieri (POD, misure, anagrafiche, delibere).</li>
    <li>Autorizzare i collegamenti con {{TRADER_RAGIONE_SOCIALE}} per gestione sconti in fattura dei riparti.</li>
  </ul>

  <h2>Art. 6 — Clausole di tutela (non vessatorie)</h2>
  <ul>
    <li>Responsabilità limitata al dolo o colpa grave.</li>
    <li>Penale moratoria ragionevole per ritardi documentali che impediscano adempimenti GSE.</li>
    <li>Continuità del servizio in caso di cessione impianti/rami d'azienda, con facoltà di subentro.</li>
  </ul>

  <h2>Art. 7 — Trattamento dati</h2>
  <p>Ai sensi del GDPR, le parti agiscono come autonomi titolari; si allega informativa e, ove necessario, nomina a responsabile esterno.</p>

  <h2>Art. 8 — Foro e legge applicabile</h2>
  <p>Legge italiana; foro competente secondo criteri del consumatore ove applicabili, altrimenti quello della sede della CER.</p>

  <div class="sig">
    <div>Luogo e data: {{CER_COMUNE}}, ____ / ____ / ______</div>
    <div>Il Gestore: ____________________</div>
    <div>La CER: ____________________</div>
  </div>
  <p class="muted">Codice: SERVIZI_CER_CTUSER — Allegati: A) Listino servizi; B) Informativa privacy; C) Schema riparti.</p>
</body></html>`;

const STARTER_HTML_PROSUMER = `<!doctype html>
<html><head><meta charset="utf-8"><title>Adesione Prosumer</title>
<style>body{font:12pt/1.4 'Times New Roman',serif;padding:18mm}h1{font-size:16pt;text-align:center}@page{size:A4;margin:18mm}</style></head>
<body>
<h1>Modulo di Adesione del Prosumer alla CER "{{CER_NAME}}"</h1>
<p>Il sottoscritto aderisce alla Comunità Energetica con POD ______, riconoscendo i limiti di riparto (Prosumer max {{PROSUMER_MAX50}}%) e la quota gestionale CER TO USER {{CTUSER_QUOTA_15}}% su VT lordo {{VT_LORDO_BASE}} ({{QS_15_FLAG}}). Autorizza i flussi con {{TRADER_RAGIONE_SOCIALE}} per eventuali sconti in fattura.</p>
<p>Data: ____/____/______ — Firma: ___________________</p>
</body></html>`;

const STARTER_HTML_STATUTO = `<!doctype html>
<html><head><meta charset="utf-8"><title>Statuto — Canovaccio</title>
<style>body{font:12pt/1.4 'Times New Roman',serif;padding:18mm}h1{font-size:16pt;text-align:center}@page{size:A4;margin:18mm}</style></head>
<body>
<h1>Statuto della CER "{{CER_NAME}}" — Canovaccio</h1>
<ol>
  <li>Forma: Associazione riconosciuta con CF {{CER_CF}}, sede {{CER_ADDRESS}}.</li>
  <li>Oggetto: promozione energia condivisa; limiti interni riparto: Produttore {{PRODUTTORE_MAX55}}%, Prosumer {{PROSUMER_MAX50}}%, Gestore {{CTUSER_QUOTA_15}}% su VT lordo {{VT_LORDO_BASE}}, residuo ai consumer {{RIPARTO_RESIDUALE_CONSUMER}}%.</li>
  <li>Cabina Primaria: {{CABINA_PRIMARIA}}. Data costituzione: {{DATA_COSTITUZIONE}}.</li>
</ol>
</body></html>`;
// === CTU: Registry loader (non tocca l'HTML) ===
(async () => {
  try {
    const reg = await fetch('/data/models/contracts/models.json', { cache: 'no-store' });
    if (!reg.ok) return;
    const json = await reg.json();
    const models = Array.isArray(json?.models) ? json.models : [];
    // Prendi il nostro modello oppure il primo disponibile
    const m = models.find(x => x.id === 'contratto_servizi_certouser_v1') || models[0];
    if (!m || !m.files || !m.files.html) return;
    const r = await fetch(m.files.html, { cache: 'no-store' });
    if (!r.ok) return;
    const html = await r.text();

    // Inietta nel runtime usato dalla pagina
    templates = [{ name: m.name || m.id, code: (m.id || 'MODEL').toUpperCase(), desc: 'Registry', html }];
    currentTemplateIndex = 0;
    if (typeof renderTemplateList === 'function') renderTemplateList();
    if (typeof generate === 'function') generate('preview');
    console.log('CTU loader: modello caricato dal registry:', m.id);
  } catch (e) {
    console.error('CTU loader error', e);
  }
})();
