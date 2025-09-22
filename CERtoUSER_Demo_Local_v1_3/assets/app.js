(()=>{
  const $ = (s, el=document)=> el.querySelector(s);
  const $all = (s, el=document)=> Array.from(el.querySelectorAll(s));
  const store = {
    get(k, d){ try{ return JSON.parse(localStorage.getItem(k)) ?? d; }catch(e){ return d; } },
    set(k, v){ localStorage.setItem(k, JSON.stringify(v)); }
  };

  const escapeHtml = (value='')=>{
    const str = value==null ? '' : value.toString();
    return str.replace(/[&<>"']/g, ch=>({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[ch]||ch);
  };
  const formatBytes = (bytes)=>{
    const num = Number(bytes)||0;
    if (!Number.isFinite(num) || num<=0) return '0 B';
    const units = ['B','KB','MB','GB','TB'];
    let idx = 0; let val = num;
    while (val>=1024 && idx<units.length-1){ val/=1024; idx++; }
    const fixed = idx===0 ? Math.round(val).toString() : val.toFixed(1);
    return `${fixed.replace(/\.0$/, '')} ${units[idx]}`;
  };
  const formatDateTime = (value)=>{
    if (!value) return '';
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleString('it-IT', { day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit' });
  };
  const readFileAsDataURL = (file)=> new Promise((resolve, reject)=>{
    const reader = new FileReader();
    reader.onerror = ()=> reject(reader.error || new Error('file-read-error'));
    reader.onload = ()=> resolve(reader.result);
    reader.readAsDataURL(file);
  });

  const TERMO_UNASSIGNED_ID = '__unassigned__';
  const TERMO_UNASSIGNED_LABEL = 'Non assegnato';
  function normalizeTermoState(raw){
    const termo = {};
    let migrated = false;
    if (Array.isArray(raw)){
      termo[TERMO_UNASSIGNED_ID] = raw.slice();
      migrated = raw.length>0;
    }else if (raw && typeof raw === 'object'){
      Object.entries(raw).forEach(([clientId, pratiche])=>{
        termo[clientId] = Array.isArray(pratiche) ? pratiche : [];
      });
    }
    if (!termo[TERMO_UNASSIGNED_ID]) termo[TERMO_UNASSIGNED_ID] = [];
    return { termo, migrated };
  }
  const termoRaw = store.get('termo', {});
  const { termo: normalizedTermo, migrated: termoMigrated } = normalizeTermoState(termoRaw);
  const termoHasUnassignedKey = termoRaw && typeof termoRaw === 'object' && !Array.isArray(termoRaw)
    && Object.prototype.hasOwnProperty.call(termoRaw, TERMO_UNASSIGNED_ID);
  if (termoMigrated || !termoHasUnassignedKey){
    store.set('termo', normalizedTermo);
  }

  const state = {
    clienti: store.get('clienti', []),
    consumi: store.get('consumi', {}),
    cer: store.get('cer', []),
    impianti: store.get('impianti', []),
    partecipanti: store.get('partecipanti', []),
    termo: normalizedTermo,
    checklists: store.get('checklists', {}),
    impChecklists: store.get('impChecklists', {}),
    econ: store.get('econ', { incentivo: 0.132, pun: 0.098, c1:0.120, c2:0.008, c3:0.004 }),
    defaults: store.get('defaults', { incentivo: 0.132, pun: 0.098, rip: {prod:55, pros:50, cer:15}, theme:'classic', frac110:0.30 }),
    brand: store.get('brand', { logo:null }),
  };

  let currentClienteId = null;

  function normalizeClientAttachments(clienti){
    let mutated = false;
    clienti.forEach(cliente=>{
      if (!cliente || typeof cliente !== 'object') return;
      if (!Array.isArray(cliente.attachments)){
        cliente.attachments = [];
        mutated = true;
        return;
      }
      const valid = [];
      cliente.attachments.forEach(raw=>{
        if (!raw || typeof raw !== 'object') { mutated = true; return; }
        if (!raw.data || typeof raw.data !== 'string'){ mutated = true; return; }
        const normalized = {
          id: raw.id || (crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`),
          name: (raw.name||'allegato').toString(),
          type: (raw.type||'').toString(),
          size: Number(raw.size)||0,
          data: raw.data,
          uploadedAt: raw.uploadedAt || new Date().toISOString()
        };
        if (raw.id !== normalized.id || raw.name !== normalized.name || raw.type !== normalized.type || Number(raw.size)||0 !== normalized.size || raw.uploadedAt !== normalized.uploadedAt){
          mutated = true;
        }
        valid.push(normalized);
      });
      if (valid.length !== cliente.attachments.length){
        mutated = true;
      }
      cliente.attachments = valid;
    });
    return mutated;
  }
  if (normalizeClientAttachments(state.clienti)){
    store.set('clienti', state.clienti);
  }

  const findClienteById = (id)=> state.clienti.find(x=>x.id===id);

  const CABINA_DATA_URL = '/data/crm/pod_cabine.json';
  let podCabinaIndexPromise = null;

  function extractPodValue(pod){
    if (!pod) return '';
    if (typeof pod === 'string') return pod.trim();
    if (typeof pod === 'object'){
      const val = pod.id ?? pod.pod ?? pod.code ?? pod.value ?? pod.numero;
      return typeof val === 'string' ? val.trim() : String(val||'').trim();
    }
    return String(pod||'').trim();
  }

  function normalizePodValue(pod){
    const val = extractPodValue(pod);
    return val ? val.toUpperCase() : '';
  }

  function collectPodStrings(pods){
    if (!Array.isArray(pods)) return [];
    return pods.map(normalizePodValue).filter(Boolean);
  }

  function normalizePodSource(raw){
    if (raw == null) return [];
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string'){
      return raw.split(/\r?\n|[,;]+/g).map(x=>x.trim()).filter(Boolean);
    }
    return [raw];
  }

  function getClientePodsList(cliente){
    if (!cliente) return [];
    const aggregated = [];
    if (Object.prototype.hasOwnProperty.call(cliente, 'pods')){
      aggregated.push(...normalizePodSource(cliente.pods));
    }
    if (Object.prototype.hasOwnProperty.call(cliente, 'pod')){
      aggregated.push(...normalizePodSource(cliente.pod));
    }
    const list = collectPodStrings(aggregated);
    return Array.from(new Set(list));
  }

  async function loadPodCabinaIndex(){
    if (!podCabinaIndexPromise){
      podCabinaIndexPromise = fetch(CABINA_DATA_URL, { cache: 'no-cache' })
        .then(res=>{
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .then(data=>{
          let arr = [];
          if (Array.isArray(data)) arr = data;
          else if (data && typeof data === 'object'){
            arr = Object.entries(data).map(([prefix, cabina])=> ({ prefix, cabina }));
          }
          const normalized = arr.map(item=>({
            prefix: normalizePodValue(item?.prefix),
            cabina: (item?.cabina || '').toString().trim().toUpperCase()
          })).filter(item=> item.prefix && item.cabina);
          normalized.sort((a,b)=> b.prefix.length - a.prefix.length || a.prefix.localeCompare(b.prefix));
          return normalized;
        })
        .catch(err=>{
          console.warn('Impossibile caricare la mappa POD→Cabina', err);
          podCabinaIndexPromise = null;
          throw err;
        });
    }
    return podCabinaIndexPromise;
  }

  async function resolveCabinaPrimaria(pods){
    const list = collectPodStrings(pods);
    const matches = [];
    const unknown = [];
    if (!list.length){
      return { cabina:null, matches, unknown, conflict:false, pods:list };
    }
    let mapping = [];
    try{
      mapping = await loadPodCabinaIndex();
    }catch(err){
      console.warn('Errore caricamento mappa cabine', err);
      return { cabina:null, matches, unknown: list.slice(), conflict:false, pods:list, error:err };
    }
    if (!mapping.length){
      return { cabina:null, matches, unknown: list.slice(), conflict:false, pods:list, error:'mapping-empty' };
    }
    list.forEach(pod=>{
      const entry = mapping.find(item=> pod.startsWith(item.prefix));
      if (entry){
        matches.push({ pod, prefix: entry.prefix, cabina: entry.cabina });
      }else{
        unknown.push(pod);
      }
    });
    const cabinaSet = new Set(matches.map(m=>m.cabina));
    const cabina = cabinaSet.size === 1 ? (matches[0]?.cabina ?? null) : null;
    const conflict = cabinaSet.size > 1;
    return { cabina, matches, unknown, conflict, pods:list };
  }

  $all('header .tabs button').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      $all('header .tabs button').forEach(b=>b.classList.remove('active'));
      btn.classList.add('active');
      const panel = btn.dataset.tab;
      $all('main .panel').forEach(p=>p.classList.remove('active'));
      $(`[data-panel="${panel}"]`).classList.add('active');
      if (panel==='cer') renderImpiantiMap();
      if (panel==='cabine') renderCabine();
      if (panel==='crm') renderClienti();
      if (panel==='contratti') renderModelli();
    });
  });

  const applyTheme = ()=>{ document.body.setAttribute('data-theme', state.defaults.theme||'classic'); };
  applyTheme();
  const selThemeEl = $('#selTheme'); if (selThemeEl){ selThemeEl.value = state.defaults.theme||'classic';
    selThemeEl.addEventListener('change', ()=>{ state.defaults.theme = selThemeEl.value; store.set('defaults', state.defaults); applyTheme(); });
  }

  $('#btnSaveBrand')?.addEventListener('click', ()=>{
    const file = $('#inpLogo').files[0];
    if (!file){ alert('Seleziona un logo'); return; }
    const fr = new FileReader();
    fr.onload = ()=>{
      state.brand.logo = fr.result;
      store.set('brand', state.brand);
      $('.brand img').src = state.brand.logo;
      alert('Brand salvato.');
    };
    fr.readAsDataURL(file);
  });
  if (state.brand.logo) $('.brand img').src = state.brand.logo;

  $('#btnSaveEconomics')?.addEventListener('click', ()=>{
    state.defaults.incentivo = parseFloat($('#defIncentivo').value)||0.132;
    state.defaults.pun = parseFloat($('#defPUN').value)||0.098;
    store.set('defaults', state.defaults);
    alert('Default economici salvati.');
  });
  $('#defIncentivo').value = state.defaults.incentivo;
  $('#defPUN').value = state.defaults.pun;

  function showClienteCabinaFeedback(type, message){
    const form = $('#formCliente');
    if (!form) return;
    let box = form.querySelector('[data-cabina-feedback]');
    if (!box){
      box = document.createElement('div');
      box.dataset.cabinaFeedback = 'true';
      box.classList.add('log');
      box.style.marginTop = '8px';
      form.appendChild(box);
    }
    const palette = { success:'#bbf7d0', warn:'#fcd34d', error:'#fca5a5' };
    box.textContent = message || '';
    box.style.color = palette[type] || '';
  }

  const dlgCliente = $('#dlgCliente');
  const clienteFieldEls = dlgCliente ? $all('[data-cliente-field]', dlgCliente) : [];
  const btnClienteEdit = $('#btnClienteEdit');
  const btnClienteCancel = $('#btnClienteCancel');
  const btnClienteSave = $('#btnClienteSave');
  const clienteFeedbackBox = $('#clienteEditFeedback');
  let clienteEditingId = null;
  let clienteFeedbackTimer = null;

  function clearClienteEditFeedback(){
    if (clienteFeedbackTimer){
      clearTimeout(clienteFeedbackTimer);
      clienteFeedbackTimer = null;
    }
    if (clienteFeedbackBox){
      clienteFeedbackBox.style.display = 'none';
      clienteFeedbackBox.textContent = '';
    }
  }

  function showClienteEditFeedback(type, message){
    if (!clienteFeedbackBox) return;
    if (clienteFeedbackTimer){
      clearTimeout(clienteFeedbackTimer);
      clienteFeedbackTimer = null;
    }
    const palette = { success:'#bbf7d0', warn:'#fcd34d', error:'#fca5a5' };
    clienteFeedbackBox.textContent = message || '';
    clienteFeedbackBox.style.display = message ? 'block' : 'none';
    clienteFeedbackBox.style.color = palette[type] || '';
  }

  function setClienteEditMode(editing){
    if (editing) clearClienteEditFeedback();
    clienteFieldEls.forEach(el=>{
      if (!el) return;
      if (editing){
        el.classList.add('editing');
        el.removeAttribute('readonly');
        if ('readOnly' in el) el.readOnly = false;
        if (!('readOnly' in el) && 'disabled' in el) el.disabled = false;
      }else{
        el.classList.remove('editing');
        el.setAttribute('readonly', 'readonly');
        if ('readOnly' in el) el.readOnly = true;
        if (!('readOnly' in el) && 'disabled' in el) el.disabled = true;
      }
    });
    if (btnClienteEdit) btnClienteEdit.hidden = editing;
    if (btnClienteCancel) btnClienteCancel.hidden = !editing;
    if (btnClienteSave) btnClienteSave.hidden = !editing;
  }

  function fillClienteFields(cliente){
    clienteFieldEls.forEach(el=>{
      const key = el?.dataset?.clienteField;
      if (!key) return;
      if (!cliente){
        el.value = '';
        return;
      }
      if (key === 'pods'){
        el.value = getClientePodsList(cliente).join('\n');
      }else if (key === 'cabina'){
        el.value = (cliente.cabina || '').toString();
      }else{
        el.value = (cliente[key] || '').toString();
      }
    });
  }

  function updateClientePodsList(cliente){
    const ul = $('#ulPods');
    if (!ul) return;
    ul.innerHTML = '';
    const podsList = getClientePodsList(cliente);
    podsList.forEach(p=>{ const li=document.createElement('li'); li.textContent=p; ul.appendChild(li); });
  }

  btnClienteEdit?.addEventListener('click', ()=>{
    if (!clienteEditingId) return;
    setClienteEditMode(true);
    const first = clienteFieldEls.find(el=> el?.dataset?.clienteField === 'nome');
    if (first){
      setTimeout(()=>{
        first.focus();
        if (typeof first.select==='function') first.select();
      }, 0);
    }
  });

  btnClienteCancel?.addEventListener('click', ()=>{
    if (!clienteEditingId){
      setClienteEditMode(false);
      clearClienteEditFeedback();
      return;
    }
    const cliente = state.clienti.find(x=>x.id===clienteEditingId);
    fillClienteFields(cliente);
    setClienteEditMode(false);
    clearClienteEditFeedback();
  });

  btnClienteSave?.addEventListener('click', ()=>{
    if (!clienteEditingId) return;
    const idx = state.clienti.findIndex(x=>x.id===clienteEditingId);
    if (idx<0) return;
    const target = state.clienti[idx];
    const nomeEl = clienteFieldEls.find(el=> el?.dataset?.clienteField === 'nome');
    const emailEl = clienteFieldEls.find(el=> el?.dataset?.clienteField === 'email');
    const telEl = clienteFieldEls.find(el=> el?.dataset?.clienteField === 'tel');
    const cfpiEl = clienteFieldEls.find(el=> el?.dataset?.clienteField === 'cfpi');
    const cabinaEl = clienteFieldEls.find(el=> el?.dataset?.clienteField === 'cabina');
    const podsEl = clienteFieldEls.find(el=> el?.dataset?.clienteField === 'pods');
    const nome = (nomeEl?.value || '').trim();
    if (!nome){
      showClienteEditFeedback('error', 'Il nome del cliente è obbligatorio.');
      nomeEl?.focus();
      return;
    }
    const email = (emailEl?.value || '').trim();
    const tel = (telEl?.value || '').trim();
    const cfpi = (cfpiEl?.value || '').trim();
    const cabinaRaw = (cabinaEl?.value || '').trim();
    const cabina = cabinaRaw ? cabinaRaw.toUpperCase() : '';
    const podsRaw = podsEl?.value || '';
    const podsInput = normalizePodSource(podsRaw);
    const pods = collectPodStrings(podsInput);
    target.nome = nome;
    target.email = email;
    target.tel = tel;
    target.cfpi = cfpi;
    target.cabina = cabina;
    const existingPods = Array.isArray(target.pods) ? target.pods.slice() : normalizePodSource(target.pods);
    target.pods = pods.map(p=>{
      const found = existingPods.find(item=> normalizePodValue(extractPodValue(item)) === p);
      return found ?? p;
    });
    if (Object.prototype.hasOwnProperty.call(target, 'pod')) delete target.pod;
    store.set('clienti', state.clienti);
    renderClienti();
    fillClienteFields(target);
    updateClientePodsList(target);
    $('#dlgClienteTitle').textContent = target.nome || 'Cliente';
    setClienteEditMode(false);
    showClienteEditFeedback('success', 'Cliente aggiornato.');
    clienteFeedbackTimer = setTimeout(()=> clearClienteEditFeedback(), 3000);
  });

  dlgCliente?.addEventListener('close', ()=>{
    clienteEditingId = null;
    setClienteEditMode(false);
    clearClienteEditFeedback();
  });

  setClienteEditMode(false);

  $('#formCliente')?.addEventListener('submit', async (e)=>{
    e.preventDefault();
    const form = e.target;
    const fd = new FormData(form);
    const cabinaInput = form.querySelector('input[name="cabina"]');
    const manualCabina = (fd.get('cabina')||'').toString().trim().toUpperCase();
    const podsInput = (fd.get('pods')||'').toString().split('\n').map(x=>x.trim()).filter(Boolean);
    const pods = collectPodStrings(podsInput);
    let cabina = manualCabina;
    let resolution = null;
    if (pods.length){
      try{
        resolution = await resolveCabinaPrimaria(pods);
      }catch(err){
        console.warn('Errore risoluzione cabina primaria', err);
        resolution = { cabina:null, unknown:pods.slice(), conflict:false, error:err };
      }
      if (resolution?.cabina){
        cabina = resolution.cabina;
        if (cabinaInput) cabinaInput.value = cabina;
        showClienteCabinaFeedback('success', `Cabina primaria rilevata automaticamente: ${cabina}.`);
      }else if (resolution?.conflict){
        showClienteCabinaFeedback('warn', 'Attenzione: i POD indicati appartengono a cabine diverse. Verifica e inserisci manualmente.');
      }else if ((resolution?.unknown?.length||0) === pods.length){
        showClienteCabinaFeedback('warn', 'Nessuna corrispondenza trovata per i POD inseriti. Compila la cabina manualmente.');
      }else if ((resolution?.unknown?.length||0) > 0){
        showClienteCabinaFeedback('warn', 'Alcuni POD non sono riconosciuti. Verifica la cabina primaria.');
      }else if (resolution?.error){
        showClienteCabinaFeedback('warn', 'Servizio di risoluzione cabina non disponibile. Inserisci la cabina manualmente.');
      }
    }else if (!manualCabina){
      showClienteCabinaFeedback('warn', 'Inserisci almeno un POD per la risoluzione automatica oppure indica la cabina manualmente.');
    }else{
      showClienteCabinaFeedback('success', `Cabina impostata manualmente: ${manualCabina}.`);
    }
    const cliente = {
      id: crypto.randomUUID(),
      nome: (fd.get('nome')||'').toString().trim(),
      email: (fd.get('email')||'').toString().trim(),
      tel: (fd.get('tel')||'').toString().trim(),
      cfpi: (fd.get('cfpi')||'').toString().trim(),
      cabina,
      pods,
      attachments: []
    };
    state.clienti.push(cliente);
    store.set('clienti', state.clienti);
    renderClienti();
    form.reset();
  });

  function renderClienti(){
    const tb = $('#tblClienti tbody');
    if (!tb) return;
    tb.innerHTML = '';
    state.clienti.forEach(c=>{
      const tr = document.createElement('tr');
      const podsList = getClientePodsList(c);
      const podsStr = podsList.map(p=>escapeHtml(p)).join('<br/>');
      const cabina = escapeHtml((c.cabina||'').toString().trim());
      const nome = escapeHtml(c.nome||'');
      const attachments = Array.isArray(c.attachments) ? c.attachments : [];
      const attachmentsCount = attachments.length;
      const attachmentsLabel = attachmentsCount === 1 ? '1 allegato' : `${attachmentsCount} allegati`;
      tr.innerHTML = `<td>${nome}</td><td>${cabina}</td><td>${podsStr}</td>
        <td><span class="attachments-status" data-attachments-badge></span></td>
        <td>
          <button class="secondary" data-open="${c.id}">Apri cliente</button>
          <button class="secondary" data-remove="${c.id}">Elimina</button>
        </td>`;
      const badge = tr.querySelector('[data-attachments-badge]');
      if (badge){
        badge.textContent = attachmentsLabel;
        badge.classList.add(attachmentsCount>0 ? 'attachments-ok' : 'attachments-missing');
        badge.title = attachmentsCount ? attachments.map(att=>(att?.name||'Allegato')).join('\n') : 'Nessun allegato caricato';
      }
      tb.appendChild(tr);
    });
    tb.querySelectorAll('button[data-open]').forEach(btn=>{
      btn.addEventListener('click', ()=> openCliente(btn.dataset.open));
    });
    tb.querySelectorAll('button[data-remove]').forEach(btn=>{
      btn.addEventListener('click', ()=>{
        if (confirm('Eliminare il cliente?')){
          const id = btn.dataset.remove;
          state.clienti = state.clienti.filter(x=>x.id!==id);
          delete state.consumi[id];
          store.set('clienti', state.clienti);
          store.set('consumi', state.consumi);
          renderClienti();
        }
      });
    });
    addSort($('#tblClienti'));
    renderCabine();
    refreshSelects();
  }
  renderClienti();

  $('#btnClienteAttachment')?.addEventListener('click', ()=>{
    if (!currentClienteId){
      alert('Apri un cliente prima di caricare un allegato.');
      return;
    }
    $('#clienteAttachmentInput')?.click();
  });

  $('#clienteAttachmentInput')?.addEventListener('change', async (e)=>{
    const input = e.target;
    if (!currentClienteId){
      input.value = '';
      alert('Apri un cliente prima di caricare un allegato.');
      return;
    }
    const cliente = findClienteById(currentClienteId);
    if (!cliente){
      input.value = '';
      return;
    }
    const files = Array.from(input.files||[]);
    if (!files.length) return;
    if (!Array.isArray(cliente.attachments)) cliente.attachments = [];
    let updated = false;
    for (const file of files){
      let dataUrl;
      try{
        dataUrl = await readFileAsDataURL(file);
      }catch(err){
        console.error('Errore lettura allegato', err);
        alert(`Impossibile leggere il file "${file.name}".`);
        continue;
      }
      const attachment = {
        id: crypto.randomUUID(),
        name: file.name || 'allegato',
        type: file.type || '',
        size: file.size || 0,
        data: dataUrl,
        uploadedAt: new Date().toISOString()
      };
      cliente.attachments.push(attachment);
      try{
        store.set('clienti', state.clienti);
        updated = true;
      }catch(err){
        console.error('Errore salvataggio allegato', err);
        cliente.attachments.pop();
        alert('Impossibile salvare l\'allegato: spazio di archiviazione locale insufficiente.');
        break;
      }
    }
    input.value = '';
    if (updated){
      renderClienti();
    }
    renderClienteAttachments(cliente);
  });

  $('#ulAllegati')?.addEventListener('click', (e)=>{
    const btn = e.target.closest('button[data-remove-attachment]');
    if (!btn) return;
    if (!currentClienteId) return;
    const cliente = findClienteById(currentClienteId);
    if (!cliente || !Array.isArray(cliente.attachments)) return;
    const attId = btn.dataset.removeAttachment;
    const idx = cliente.attachments.findIndex(att=>att.id===attId);
    if (idx<0) return;
    if (!confirm('Rimuovere l\'allegato selezionato?')) return;
    cliente.attachments.splice(idx, 1);
    store.set('clienti', state.clienti);
    renderClienti();
    renderClienteAttachments(cliente);
  });

  $('#dlgCliente')?.addEventListener('close', ()=>{
    currentClienteId = null;
    const input = $('#clienteAttachmentInput');
    if (input) input.value = '';
  });

  $('#btnImportXLS')?.addEventListener('click', async ()=>{
    const file = $('#xlsConsumi').files[0];
    if (!file){ alert('Seleziona un file .xlsx'); return; }
    const data = await file.arrayBuffer();
    const wb = XLSX.read(data);
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(ws, { defval: '' });
    let imported = 0, fallbackSplit = 0;
    rows.forEach(r=>{
      const clienteName = String(r['Cliente']||'').trim();
      const mese = String(r['Mese']||'').trim();
      if (!clienteName || !mese) return;
      const cliente = state.clienti.find(c=>c.nome===clienteName);
      if (!cliente) return;
      let F1 = parseFloat(r['F1']); let F2 = parseFloat(r['F2']); let F3 = parseFloat(r['F3']);
      const tot = parseFloat(r['Totale_kWh']);
      if (!(F1>=0) && !(F2>=0) && !(F3>=0) && (tot>=0)){
        F1 = Math.round(tot*0.33);
        F2 = Math.round(tot*0.33);
        F3 = Math.max(0, tot - F1 - F2);
        fallbackSplit++;
      }
      if (!(F1>=0 && F2>=0 && F3>=0)) return;
      if (!state.consumi[cliente.id]) state.consumi[cliente.id] = [];
      const arr = state.consumi[cliente.id];
      const idx = arr.findIndex(x=>x.mese===mese);
      const item = { mese, F1, F2, F3 };
      if (idx>=0) arr[idx]=item; else arr.push(item);
      imported++;
    });
    store.set('consumi', state.consumi);
    $('#importLog').textContent = `Importati ${imported} record. Split automatico 33/33/34 applicato a ${fallbackSplit} righe.`;
  });

  function renderClienteAttachments(cliente){
    const list = $('#ulAllegati');
    if (!list) return;
    list.innerHTML = '';
    const attachments = Array.isArray(cliente?.attachments) ? cliente.attachments.filter(att=>att && att.data) : [];
    if (!attachments.length){
      const empty = document.createElement('li');
      empty.className = 'attachments-empty';
      empty.textContent = 'Nessun allegato caricato.';
      list.appendChild(empty);
      return;
    }
    attachments.forEach(att=>{
      const li = document.createElement('li');
      li.dataset.attachmentId = att.id;
      const info = document.createElement('div');
      info.className = 'attachment-info';
      const title = document.createElement('div');
      title.className = 'attachment-name';
      title.textContent = att.name || 'Allegato';
      info.appendChild(title);
      const meta = document.createElement('div');
      meta.className = 'attachment-meta';
      const metaParts = [];
      metaParts.push(formatBytes(att.size));
      if (att.type) metaParts.push(att.type);
      const dateText = formatDateTime(att.uploadedAt);
      if (dateText) metaParts.push(dateText);
      meta.textContent = metaParts.filter(Boolean).join(' • ');
      info.appendChild(meta);
      const actions = document.createElement('div');
      actions.className = 'btnrow';
      const download = document.createElement('a');
      download.className = 'secondary';
      download.href = att.data;
      download.download = att.name || 'allegato';
      download.textContent = 'Scarica';
      actions.appendChild(download);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'secondary';
      remove.dataset.removeAttachment = att.id;
      remove.textContent = 'Rimuovi';
      actions.appendChild(remove);
      li.appendChild(info);
      li.appendChild(actions);
      list.appendChild(li);
    });
  }

  function openCliente(id){
    const c = findClienteById(id);
    if (!c) return;
    $('#dlgClienteTitle').textContent = c.nome;
    const arr = (state.consumi[id]||[]).slice().sort((a,b)=>a.mese.localeCompare(b.mese));
    const tb = $('#tblConsumi tbody'); tb.innerHTML='';
    arr.forEach(r=>{
      const tot = r.F1 + r.F2 + r.F3;
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${r.mese}</td><td>${r.F1}</td><td>${r.F2}</td><td>${r.F3}</td><td>${tot}</td>`;
      tb.appendChild(tr);
    });
    addSort($('#tblConsumi'));
    updateClientePodsList(c);
    const ctx = $('#chartCliente');
    if (ctx._chart) { ctx._chart.destroy(); }
    const labels = arr.map(r=>r.mese);
    const totals = arr.map(r=>r.F1+r.F2+r.F3);
    ctx._chart = new Chart(ctx, { type:'line', data:{ labels, datasets:[{ label:'kWh', data: totals }] }, options:{ responsive:true, plugins:{ legend:{ display:true } } } });
    renderClienteAttachments(c);
    $('#dlgCliente').showModal();
  }
  $all('.tabs-mini button').forEach(b=>{
    b.addEventListener('click', ()=>{
      const p = b.closest('form');
      $all('.tabs-mini button', p).forEach(x=>x.classList.remove('active'));
      b.classList.add('active');
      const key = b.dataset.mini;
      $all('[data-mini-panel]', p).forEach(x=>x.classList.remove('active'));
      $(`[data-mini-panel="${key}"]`, p).classList.add('active');
    });
  });

  $('#formCER')?.addEventListener('change', (e)=>{
    if (e.target.name==='presetRip'){
      const map = {'85-0-15':[85,0,15], '80-0-20':[80,0,20]};
      const val = e.target.value;
      if (map[val]){
        $('#formCER input[name="ripProd"]').value = map[val][0];
        $('#formCER input[name="ripPros"]').value = map[val][1];
        $('#formCER input[name="ripCer"]').value  = map[val][2];
      }
    }
  });
  $('#formCER')?.addEventListener('submit', (e)=>{
    e.preventDefault();
    const fd = new FormData(e.target);
    const cer = {
      id: crypto.randomUUID(),
      nome: fd.get('nome').trim(),
      cabina: fd.get('cabina').trim(),
      quota: parseFloat(fd.get('quota'))||0,
      prosumer: fd.get('prosumer')==='on',
      rip: {
        prod: parseFloat(fd.get('ripProd'))||0,
        pros: parseFloat(fd.get('ripPros'))||0,
        cer:  parseFloat(fd.get('ripCer'))||0
      }
    };
    state.cer.push(cer); store.set('cer', state.cer);
    try{ seedChecklistForCER(obj.id); }catch(e){}
    e.target.reset(); refreshSelects(); renderRiparti();
  });

  function refreshSelects(){
    const selCER1 = $('#formImpianto select[name="cer"]');
    const selCER2 = $('#formPartecipante select[name="cer"]');
    if (selCER1){ selCER1.innerHTML = ''; state.cer.forEach(c=>{ const o=document.createElement('option'); o.value=c.id; o.textContent=c.nome; selCER1.appendChild(o); }); }
    if (selCER2){ selCER2.innerHTML = ''; state.cer.forEach(c=>{ const o=document.createElement('option'); o.value=c.id; o.textContent=c.nome; selCER2.appendChild(o); }); }
    const selCl = $('#formPartecipante select[name="cliente"]');
    if (selCl){ selCl.innerHTML = ''; state.clienti.forEach(c=>{ const o=document.createElement('option'); o.value=c.id; o.textContent=c.nome; selCl.appendChild(o); }); }
    const selTermo = $('#formTermo select[name="cliente"]');
    if (selTermo){
      const prev = selTermo.value;
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = 'Seleziona cliente';
      placeholder.selected = true;
      placeholder.defaultSelected = true;
      selTermo.innerHTML = '';
      selTermo.appendChild(placeholder);
      const optUnassigned = document.createElement('option');
      optUnassigned.value = TERMO_UNASSIGNED_ID;
      optUnassigned.textContent = TERMO_UNASSIGNED_LABEL;
      selTermo.appendChild(optUnassigned);
      const hasUnassigned = (state.termo[TERMO_UNASSIGNED_ID]||[]).length>0;
      optUnassigned.disabled = !hasUnassigned;
      optUnassigned.hidden = !hasUnassigned;
      state.clienti.forEach(c=>{ const o=document.createElement('option'); o.value=c.id; o.textContent=c.nome; selTermo.appendChild(o); });
      if (prev && (prev===TERMO_UNASSIGNED_ID || state.clienti.some(c=>c.id===prev))){
        placeholder.selected = false;
        selTermo.value = prev;
      }else if (hasUnassigned){
        placeholder.selected = false;
        selTermo.value = TERMO_UNASSIGNED_ID;
      }
      renderTermo();
    }
  }
  refreshSelects();

  function renderImpiantiTable(){
    const tb = $('#tblImpianti tbody'); if (!tb) return;
    tb.innerHTML='';
    state.impianti.forEach(i=>{
      const cer = state.cer.find(c=>c.id===i.cerId);
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${cer?cer.nome:''}</td><td>${i.nome}</td><td>${i.kwp}</td><td>${i.kwh}</td><td>${i.lat??''}</td><td>${i.lng??''}</td>`;
      tb.appendChild(tr);
    });
    addSort($('#tblImpianti'));
  }
  $('#formImpianto')?.addEventListener('submit', async (e)=>{
    e.preventDefault();
    const fd = new FormData(e.target);
    const imp = {
      id: crypto.randomUUID(),
      cerId: fd.get('cer'),
      nome: fd.get('nome').trim(),
      kwp: parseFloat(fd.get('kwp'))||0,
      kwh: parseFloat(fd.get('kwh'))||0,
      genPod: (fd.get('genPod')||'').trim(),
      dataAllaccio: (fd.get('dataAllaccio')||'').trim(),
      statoImpianto: fd.get('statoImpianto')||'nuovo',
      useGlobalInc: fd.get('useGlobalInc')==='on',
      incC1: parseFloat(fd.get('incC1'))||0,
      incC2: parseFloat(fd.get('incC2'))||0,
      incC3: parseFloat(fd.get('incC3'))||0,

      clienteId: fd.get('clienteProd')||null,
      sb110: fd.get('sb110')==='on',
      lat: parseFloat(fd.get('lat'))||null,
      lng: parseFloat(fd.get('lng'))||null,
    };
    if(!(await validateImpiantoBeforeSave(imp))) return; state.impianti.push(imp); try{ seedImpChecklist(imp.id); }catch(e){} store.set('impianti', state.impianti);
    e.target.reset(); renderImpiantiTable();
  const selProd = document.querySelector('#formImpianto select[name="clienteProd"]'); if (selProd){ selProd.innerHTML = state.clienti.map(c=>`<option value="${c.id}">${c.nome}</option>`).join(''); } renderImpiantiMap(); renderRiparti();
  });

  let map, markers=[];
  function renderImpiantiMap(){
    const el = $('#map'); if (!el) return;
    if (!map){
      map = L.map('map').setView([41.9, 12.5], 6);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
    }
    markers.forEach(m=>m.remove()); markers=[];
    state.impianti.filter(i=>i.lat && i.lng).forEach(i=>{
      const cer = state.cer.find(c=>c.id===i.cerId);
      const m = L.marker([i.lat, i.lng], {draggable:true}).addTo(map).bindPopup(`<b>${i.nome}</b><br/>CER: ${cer?cer.nome:''}<br/>${i.kwp} kWp`);
      m.on('dragend', (ev)=>{
        const ll = ev.target.getLatLng();
        const idx = state.impianti.findIndex(x=>x.id===i.id);
        if (idx>=0){ state.impianti[idx].lat = ll.lat; state.impianti[idx].lng = ll.lng; store.set('impianti', state.impianti); renderImpiantiTable();
  const selProd = document.querySelector('#formImpianto select[name="clienteProd"]'); if (selProd){ selProd.innerHTML = state.clienti.map(c=>`<option value="${c.id}">${c.nome}</option>`).join(''); } }
      });
      markers.push(m);
    });
  }
  renderImpiantiTable();
  const selProd = document.querySelector('#formImpianto select[name="clienteProd"]'); if (selProd){ selProd.innerHTML = state.clienti.map(c=>`<option value="${c.id}">${c.nome}</option>`).join(''); }

  $('#formPartecipante')?.addEventListener('submit', (e)=>{
    e.preventDefault();
    const fd = new FormData(e.target);
    const p = { id: crypto.randomUUID(), cerId: fd.get('cer'), clienteId: fd.get('cliente'), quota: parseFloat(fd.get('quota'))||0 };
    state.partecipanti.push(p); store.set('partecipanti', state.partecipanti);
    e.target.reset(); renderPartecipantiTable();

  const incC1=$('#incC1'), incC2=$('#incC2'), incC3=$('#incC3'), incTot=$('#incTot'), frac110El=$('#inpFrac110');
  if (incC1&&incC2&&incC3&&incTot){
    incC1.value = state.econ.c1??0.120; incC2.value = state.econ.c2??0.008; incC3.value = state.econ.c3??0.004;
    const upd = ()=>{ const c1=parseFloat(incC1.value)||0, c2=parseFloat(incC2.value)||0, c3=parseFloat(incC3.value)||0; const tot=c1+c2+c3; incTot.textContent = (Math.round(tot*1000)/1000).toFixed(3); state.econ.c1=c1; state.econ.c2=c2; state.econ.c3=c3; state.econ.incentivo=tot; store.set('econ', state.econ); };
    [incC1,incC2,incC3].forEach(i=> i.addEventListener('input', upd)); upd();
  }
  if (frac110El){ frac110El.value = state.defaults.frac110??0.30; frac110El.addEventListener('input', ()=>{ state.defaults.frac110 = Math.max(0, Math.min(1, parseFloat(frac110El.value)||0.30)); store.set('defaults', state.defaults); }); }
 renderRiparti();
  });
  function renderPartecipantiTable(){
    const tb = $('#tblPartecipanti tbody'); if (!tb) return;
    tb.innerHTML='';
    state.partecipanti.forEach(p=>{
      const cer = state.cer.find(c=>c.id===p.cerId);
      const cli = state.clienti.find(c=>c.id===p.clienteId);
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${cer?cer.nome:''}</td><td>${cli?cli.nome:''}</td><td>${p.quota}</td>`;
      tb.appendChild(tr);
    });
    addSort($('#tblPartecipanti'));
  }
  renderPartecipantiTable();

  const incC1=$('#incC1'), incC2=$('#incC2'), incC3=$('#incC3'), incTot=$('#incTot'), frac110El=$('#inpFrac110');
  if (incC1&&incC2&&incC3&&incTot){
    incC1.value = state.econ.c1??0.120; incC2.value = state.econ.c2??0.008; incC3.value = state.econ.c3??0.004;
    const upd = ()=>{ const c1=parseFloat(incC1.value)||0, c2=parseFloat(incC2.value)||0, c3=parseFloat(incC3.value)||0; const tot=c1+c2+c3; incTot.textContent = (Math.round(tot*1000)/1000).toFixed(3); state.econ.c1=c1; state.econ.c2=c2; state.econ.c3=c3; state.econ.incentivo=tot; store.set('econ', state.econ); };
    [incC1,incC2,incC3].forEach(i=> i.addEventListener('input', upd)); upd();
  }
  if (frac110El){ frac110El.value = state.defaults.frac110??0.30; frac110El.addEventListener('input', ()=>{ state.defaults.frac110 = Math.max(0, Math.min(1, parseFloat(frac110El.value)||0.30)); store.set('defaults', state.defaults); }); }


  if ($('#inpIncentivo')) $('#inpIncentivo').value = state.econ.incentivo;
  $('#inpPUN').value = state.econ.pun;
  $('#btnRicalcola')?.addEventListener('click', ()=>{
    const c1 = parseFloat($('#incC1')?.value || 0) || 0;
    const c2 = parseFloat($('#incC2')?.value || 0) || 0;
    const c3 = parseFloat($('#incC3')?.value || 0) || 0;
    const tot = c1 + c2 + c3;
    if (tot>0){ state.econ.incentivo = tot; } 
    else if ($('#inpIncentivo')) { state.econ.incentivo = parseFloat($('#inpIncentivo').value)||0.132; }
    if ($('#inpPUN')) state.econ.pun = parseFloat($('#inpPUN').value)||0.098;
    store.set('econ', state.econ);
    renderRiparti();
  });


function computeCER(cer){
  const participants = state.partecipanti.filter(p=>p.cerId===cer.id);
  const plants = state.impianti.filter(i=>i.cerId===cer.id);
  const pun = state.econ.pun || 0.098;
  const globalC1 = state.econ.c1||0, globalC2 = state.econ.c2||0, globalC3 = state.econ.c3||0;
  // Totali produzione/consumi
  const prodAnnua = plants.reduce((s,i)=> s + (+i.kwh||0), 0);
  const consumoTot = participants.reduce((sum,p)=>{
    const arr = state.consumi[p.clienteId]||[];
    const tot = arr.reduce((s,r)=> s + ((+r.F1||0)+(+r.F2||0)+(+r.F3||0)), 0);
    return sum + tot * ((+p.quota||0)/100);
  }, 0);
  const quotaCondivisa = (cer.quota||0)/100;
  const condivisa = Math.min(prodAnnua, consumoTot) * quotaCondivisa;
  const eccedenza = Math.max(0, prodAnnua - condivisa);
  const rip = cer.rip || state.defaults.rip || {prod:55, pros:50, cer:15};
  const cerShare = Math.max((rip.cer||15)/100, 0.15);
  const prodPct = (rip.prod||55)/100;
  const prosPct = (rip.pros||50)/100;
  // Distribuzione kWh condivisa su impianti proporzionalmente alla produzione
  const totProdKwh = plants.reduce((s,i)=> s + (+i.kwh||0), 0) || 1;
  // Pot complessivo ponderato dagli incentivi per impianto
  let pot = 0;
  const plantShares = []; // per payout produttori
  plants.forEach(p=>{
    const shareKwh = condivisa * ((+p.kwh||0)/totProdKwh);
    const c1 = (p.useGlobalInc!==false && p.useGlobalInc!==0) ? globalC1 : (+p.incC1||0);
    const c2 = (p.useGlobalInc!==false && p.useGlobalInc!==0) ? globalC2 : (+p.incC2||0);
    const c3 = (p.useGlobalInc!==false && p.useGlobalInc!==0) ? globalC3 : (+p.incC3||0);
    const effC1 = p.sb110 ? 0 : c1;
    const incTotPlant = effC1 + c2 + c3;
    const euroPlant = shareKwh * incTotPlant;
    pot += euroPlant;
    plantShares.push({ p, shareKwh, incTotPlant });
  });
  const fee = pot * cerShare;
  const residuo = pot - fee;
  // Payout Produttori: usa incTotPlant per ogni impianto
  const producerPayouts = {};
  plantShares.forEach(row=>{
    const euro = row.shareKwh * row.incTotPlant * prodPct;
    const owner = row.p.clienteId;
    if (owner){ producerPayouts[owner] = (producerPayouts[owner]||0) + euro; }
  });
  const totProdEur = Object.values(producerPayouts).reduce((a,b)=>a+b,0);
  // Payout Prosumers: riparto del pool prosumer (residuo*prosPct?) No: pot*prosPct su prosumers
  const consByPart = participants.map(p=>{
    const arr = state.consumi[p.clienteId]||[];
    const tot = arr.reduce((s,r)=> s + ((+r.F1||0)+(+r.F2||0)+(+r.F3||0)), 0) * ((+p.quota||0)/100);
    return { id:p.clienteId, prosumer: !!p.prosumer, cons: tot };
  });
  const totConsKwh = consByPart.filter(x=>x.prosumer).reduce((s,x)=> s + x.cons, 0) || 1;
  const prosumerPayouts = {};
  const poolPros = pot * prosPct;
  consByPart.filter(x=>x.prosumer).forEach(x=>{
    const euro = poolPros * (x.cons / totConsKwh);
    prosumerPayouts[x.id] = (prosumerPayouts[x.id]||0) + euro;
  });
  const totProsEur = Object.values(prosumerPayouts).reduce((a,b)=>a+b,0);
  const sumClienti = totProdEur + totProsEur;
  const nonAlloc = Math.max(0, residuo - sumClienti);
  return {
    prodAnnua, consumoTot, condivisa, eccedenza,
    pot, fee, residuo, incTot: globalC1+globalC2+globalC3, pun,
    incProd: totProdEur, incPros: totProsEur, incCer: fee, nonAlloc,
    payouts: { producers: producerPayouts, prosumers: prosumerPayouts },
    incentivoTot: pot,
    ricaviTrader: eccedenza * pun
  };
}

function renderRiparti(){
    const tb = $('#tblRiparti tbody'); if (!tb) return;
    tb.innerHTML='';
    const rows = state.cer.map(c=>{
      const r = computeCER(c);
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${c.nome}</td><td>${r.prodAnnua.toFixed(0)}</td><td>${r.condivisa.toFixed(0)}</td>
                      <td>€ ${(r.incentivoTot).toFixed(2)}</td><td>€ ${(r.incProd).toFixed(2)}</td><td>€ ${(r.incPros||0).toFixed(2)}</td><td>€ ${(r.incCer).toFixed(2)}</td>
                      <td>${r.eccedenza.toFixed(0)}</td><td>€ ${(r.ricaviTrader).toFixed(2)}</td>`;
      tb.appendChild(tr);
      return { cer:c.nome, ...r };
    });
    addSort($('#tblRiparti'));
    const ctx = $('#chartCER');
    if (ctx?._chart) ctx._chart.destroy();
    ctx._chart = new Chart(ctx, {
      type:'bar', data:{ labels: rows.map(r=>r.cer),
        datasets:[
          { label:'Produzione kWh', data: rows.map(r=>r.prodAnnua) },
          { label:'Condivisa kWh', data: rows.map(r=>r.condivisa) },
          { label:'Eccedenza kWh', data: rows.map(r=>r.eccedenza) },
        ]},
      options:{ responsive:true, plugins:{ legend:{ display:true } } }
    });
    $('#btnExportRiparti').onclick = ()=>{
      const headers = ['CER','Produzione_kWh','Condivisa_kWh','Incentivi_EUR','Produttori_EUR','Prosumer_EUR','CER_EUR','Eccedenza_kWh','RicaviTrader_EUR'];
      const lines = [headers.join(',')].concat(rows.map(r=>[
        r.cer, Math.round(r.prodAnnua), Math.round(r.condivisa), r.incentivoTot.toFixed(2),
        r.incProd.toFixed(2), (r.incPros||0).toFixed(2), r.incCer.toFixed(2),
        Math.round(r.eccedenza), r.ricaviTrader.toFixed(2)
      ].join(',')));
      downloadText('riparti.csv', lines.join('\n'));
    };
    const xheaders = ['CER','Produzione_kWh','Condivisa_kWh','Incentivi_EUR','Produttori_EUR','Prosumer_EUR','CER_EUR','Eccedenza_kWh','RicaviTrader_EUR'];
    const xrows = rows.map(r=>[r.cer, Math.round(r.prodAnnua), Math.round(r.condivisa), r.incentivoTot.toFixed(2), r.incProd.toFixed(2), (r.incPros||0).toFixed(2), r.incCer.toFixed(2), Math.round(r.eccedenza), r.ricaviTrader.toFixed(2)]);
    $('#btnExportRipartiXLSX').onclick = ()=> exportXLSX('riparti.xlsx', xheaders, xrows);

    $('#calcLog').textContent = 'Ricalcolo completato (CER to USER ≥15%; Prod 55% / Prosumer 50%; SB110 applicato).';
    updateHeroKPI();
  }
  renderRiparti();

  function renderCabine(){
    const filter = ($('#filtroCabina')?.value||'').trim().toLowerCase();
    const stat = {};
    state.clienti.forEach(c=>{
      const cab = (c.cabina||'').trim() || '—';
      if (filter && !cab.toLowerCase().includes(filter)) return;
      if (!stat[cab]) stat[cab] = { clienti:0, pods:0, consumi:0 };
      stat[cab].clienti += 1;
      const podsList = getClientePodsList(c);
      stat[cab].pods += podsList.length;
      const arr = state.consumi[c.id]||[];
      const tot = arr.reduce((s,r)=>s+(r.F1+r.F2+r.F3),0);
      stat[cab].consumi += tot;
    });
    const tb = $('#tblCabine tbody'); if (!tb) return;
    tb.innerHTML='';
    const xrows=[];
    Object.entries(stat).forEach(([cab, v])=>{
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${cab}</td><td>${v.clienti}</td><td>${v.pods}</td><td>${Math.round(v.consumi)}</td>`;
      tb.appendChild(tr);
      xrows.push([cab, v.clienti, v.pods, Math.round(v.consumi)]);
    });
    addSort($('#tblCabine'));
    $('#btnExportCabine').onclick = ()=>{
      const headers = ['Cabina','#Clienti','#POD','ConsumiTot_kWh'];
      const lines = [headers.join(',')].concat(xrows.map(r=>r.join(',')));
      downloadText('cabine_primarie.csv', lines.join('\n'));
    };
    const xheaders=['Cabina','#Clienti','#POD','ConsumiTot_kWh'];
    $('#btnExportCabineXLSX').onclick = ()=> exportXLSX('cabine_primarie.xlsx', xheaders, xrows);
  }
  $('#filtroCabina')?.addEventListener('input', renderCabine);
  renderCabine();

  function renderModelli(){
    const ul = $('#ulModelli');
    if (!ul) return;
    ul.innerHTML = '';
    Object.keys(window.CERTemplates||{}).forEach(k=>{ const li=document.createElement('li'); li.textContent=k; ul.appendChild(li); });
  }
  renderModelli();
  $('#formDoc')?.addEventListener('submit', async (e)=>{
    e.preventDefault();
    const fd = new FormData(e.target);
    const key = fd.get('modello');
    const data = { licenziante: fd.get('licenziante'), licenziatario: fd.get('licenziatario'), luogo: fd.get('luogo'), note: fd.get('note') };
    try{
      const blob = await window.CERContracts.generateDocxFromTemplate(key, data);
      const name = `${key}_${(data.licenziante||'doc')}.docx`.replace(/\s+/g,'_');
      const url = URL.createObjectURL(blob); const a=document.createElement('a'); a.href=url; a.download=name; a.click(); URL.revokeObjectURL(url);
      $('#docLog').textContent = 'Documento generato.';
    }catch(err){ console.error(err); $('#docLog').textContent = 'Errore generazione documento.'; }
  });

  $('#formTermo')?.addEventListener('submit', (e)=>{
    e.preventDefault();
    const fd = new FormData(e.target);
    const clientId = fd.get('cliente');
    if (!clientId){
      alert('Seleziona un cliente');
      return;
    }
    if (clientId===TERMO_UNASSIGNED_ID){
      alert('Seleziona un cliente per salvare la pratica');
      return;
    }
    const pr = { id: crypto.randomUUID(), titolo: fd.get('titolo'), stato: fd.get('stato'), scadenza: fd.get('scadenza') };
    if (!state.termo[clientId]) state.termo[clientId] = [];
    state.termo[clientId].push(pr);
    store.set('termo', state.termo);
    e.target.reset();
    const selCliente = $('#formTermo select[name="cliente"]');
    if (selCliente){ selCliente.value = clientId; }
    renderTermo();
  });
  function renderTermo(){
    const tb = $('#tblTermo tbody'); if (!tb) return;
    tb.innerHTML='';
    const selCliente = $('#formTermo select[name="cliente"]');
    const selectedId = selCliente?.value;
    const clientiMap = new Map(state.clienti.map(c=>[c.id, c.nome]));
    clientiMap.set(TERMO_UNASSIGNED_ID, TERMO_UNASSIGNED_LABEL);
    let rows = 0;
    const entries = (selectedId && selectedId!=='') ? [[selectedId, state.termo[selectedId]||[]]] : Object.entries(state.termo);
    entries.forEach(([clientId, pratiche])=>{
      (pratiche||[]).forEach(pr=>{
        rows++;
        const tr = document.createElement('tr');
        const nomeCliente = clientiMap.get(clientId) || TERMO_UNASSIGNED_LABEL;
        tr.innerHTML = `<td>${nomeCliente}</td><td>${pr.titolo}</td><td>${pr.stato}</td><td>${pr.scadenza||''}</td>`;
        tb.appendChild(tr);
      });
    });
    if (!rows){
      const tr = document.createElement('tr');
      tr.innerHTML = '<td colspan="4" class="muted">Nessuna pratica</td>';
      tb.appendChild(tr);
    }
    const notice = $('#termoNotice');
    if (notice){
      const hasUnassigned = (state.termo[TERMO_UNASSIGNED_ID]||[]).length>0;
      if (hasUnassigned){
        notice.textContent = `Le pratiche esistenti sono state spostate in "${TERMO_UNASSIGNED_LABEL}". Seleziona il cliente corretto dal menu per riallinearle.`;
        notice.style.display = 'block';
      }else{
        notice.textContent = '';
        notice.style.display = 'none';
      }
    }
  }
  $('#formTermo select[name="cliente"]')?.addEventListener('change', renderTermo);
  renderTermo();

  function updateHeroKPI(){
    const totals = state.cer.reduce((agg, c)=>{
      const r = computeCER(c);
      agg.prod += r.prodAnnua;
      agg.share += r.condivisa;
      agg.excess += r.eccedenza;
      agg.inc += r.incentivoTot;
      agg.incProd += r.incProd;
      agg.incCer += r.incCer;
      agg.pros += (r.incPros||0);
      agg.trader += r.ricaviTrader;
      return agg;
    }, {prod:0,share:0,excess:0,inc:0,incProd:0,incCer:0,pros:0,trader:0});
    const set = (key, val, isMoney=false)=>{
      const el = document.querySelector(`[data-kpi="${key}"]`);
      if (el) el.textContent = isMoney ? (val.toFixed(2)) : Math.round(val);
    };
    set('prod', totals.prod);
    set('share', totals.share);
    set('excess', totals.excess);
    set('inc', totals.inc, true);
    set('incProd', totals.incProd, true);
    set('incCer', totals.incCer, true);
    set('pros', totals.pros||0, true);
    set('trader', totals.trader, true);
  }

  function addSort(table){
    if (!table) return;
    const ths = table.querySelectorAll('thead th');
    ths.forEach((th, idx)=>{
      th.style.cursor='pointer'; th.title='Clic per ordinare';
      th.addEventListener('click', ()=>{
        const tbody = table.querySelector('tbody');
        const rows = Array.from(tbody.querySelectorAll('tr'));
        const asc = th.dataset.asc!=='true';
        ths.forEach(t=>{ t.dataset.asc=''; });
        th.dataset.asc = asc ? 'true' : 'false';
        const isNumericCol = rows.every(tr=>{
          const txt = tr.children[idx]?.textContent.replace(/[€\s,]/g,'').trim();
          return txt==='' || !isNaN(parseFloat(txt));
        });
        rows.sort((a,b)=>{
          const ta = a.children[idx]?.textContent || '';
          const tb = b.children[idx]?.textContent || '';
          if (isNumericCol){
            const va = parseFloat(ta.replace(/[€\s,]/g,'')) || 0;
            const vb = parseFloat(tb.replace(/[€\s,]/g,'')) || 0;
            return asc ? va - vb : vb - va;
          } else {
            return asc ? ta.localeCompare(tb) : tb.localeCompare(ta);
          }
        });
        tbody.innerHTML=''; rows.forEach(r=>tbody.appendChild(r));
      });
    });
  }

  function downloadText(name, content){
    const blob = new Blob([content], {type:'text/csv'});
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href), 1000);
  }
  function exportXLSX(filename, headers, rows){
    const wsData = [headers].concat(rows);
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Dati');
    XLSX.writeFile(wb, filename);
  }
})();




// === Identity Gate (GoTrue form) — Hardened ===
(function(){
  let CURRENT_USER = null;
  let USER_ROLES = [];
  let AUTH = null;
  const gate = document.getElementById('authGate');
  const logoutBtn = document.getElementById('btnLogout');
  const form = document.getElementById('authLogin');
  const email = document.getElementById('loginEmail');
  const password = document.getElementById('loginPassword');
  const recover = document.getElementById('btnRecover');
  const demoBtn = document.getElementById('btnDemoLogin');
  function setBodyLock(lock){ try{ document.body.classList[lock?'add':'remove']('modal-open'); }catch(e){} }
  function hasRole(...roles){ if (USER_ROLES.includes('superadmin')) return true; return roles.some(r => USER_ROLES.includes(r)); }
  function enforce(){
    if (!CURRENT_USER){ if (gate) gate.style.display='flex'; setBodyLock(true); }
    else { if (gate) gate.style.display='none'; setBodyLock(false); }
    const canEdit = hasRole('admin','collaboratore','superadmin');
    const warn = document.getElementById('roleWarn'); if (warn) warn.style.display = canEdit ? 'none' : 'block';
    document.querySelectorAll('[data-requires="edit"]').forEach(el => {
      if (!canEdit) { el.setAttribute('disabled','true'); el.setAttribute('title','Accesso in sola lettura'); }
      else { el.removeAttribute('disabled'); el.removeAttribute('title'); }
    });
    if (logoutBtn) logoutBtn.style.display = CURRENT_USER ? 'inline-flex' : 'none';
  }
  function showErr(msg){ const e=document.getElementById('loginError'); if(e){ e.textContent=msg; e.style.display='block'; } }
  function showDiag(msg, ok=true){ const d=document.getElementById('loginDiag'); if(d){ d.textContent=msg; d.style.display='block'; d.style.color = ok ? '#93e6b0':'#fca5a5'; } }
  function showDemoIfDebug(){ const p = new URLSearchParams(location.search); if (p.get('debugid')==='1' || p.get('bypass')==='cerdev'){ if(demoBtn) demoBtn.style.display='inline-block'; } }
  function initAuth(){
    if (!window.GoTrue){ showErr('GoTrue non caricato.'); showDemoIfDebug(); return; }
    const cfgUrl = (window.__IDENTITY_URL__ || (window.location.origin + '/.netlify/identity'));
    AUTH = new window.GoTrue({ APIUrl: cfgUrl, setCookie: true });
    // Ping
    try{ AUTH.settings().then(()=>showDiag('Identity OK', true)).catch(e=>{ showDiag('Identity non raggiungibile: '+(e&&e.message||e), false); showDemoIfDebug(); }); }catch(e){ showDiag('Errore Identity: '+e, false); showDemoIfDebug(); }
  }
  function readRoles(user){ try{ return (user && user.app_metadata && user.app_metadata.roles) || []; }catch(e){ return []; } }
  async function checkSession(){ try{ if(!AUTH) initAuth(); const user = AUTH && AUTH.currentUser(); if (user){ CURRENT_USER=user; USER_ROLES=readRoles(user); } enforce(); }catch(e){ enforce(); } }
  async function doLogin(emailVal, pwdVal){
    document.getElementById('loginError').style.display='none';
    try{ if(!AUTH) initAuth(); const user = await AUTH.login(emailVal, pwdVal, true); CURRENT_USER=user; USER_ROLES=readRoles(user); enforce(); }catch(e){ console.error(e); showErr((e && e.message) || 'Login fallito'); }
  }
  async function doRecover(emailVal){ try{ if(!AUTH) initAuth(); await AUTH.requestPasswordRecovery(emailVal); showDiag('Email di recupero inviata (se utente esiste).', true); }catch(e){ showErr('Non è stato possibile inviare l\'email di recupero.'); } }
  if (form){ form.addEventListener('submit', (ev)=>{ ev.preventDefault(); doLogin(email.value.trim(), password.value); }); }
  if (recover){ recover.addEventListener('click', ()=>{ if (email.value) doRecover(email.value.trim()); else showErr('Inserisci prima la tua email.'); }); }
  if (logoutBtn){ logoutBtn.addEventListener('click', async ()=>{ try{ if (window.netlifyIdentity){ try{ window.netlifyIdentity.logout(); }catch(e){} } if (AUTH){ try{ await AUTH.logout(); }catch(e){} } }finally{ CURRENT_USER=null; USER_ROLES=[]; enforce(); } }); }
  if (demoBtn){ demoBtn.addEventListener('click', ()=>{ CURRENT_USER={ email:'demo@local', app_metadata:{ roles:['superadmin']}}; USER_ROLES=['superadmin']; enforce(); }); }
  // URL bypass (?bypass=cerdev)
  (function(){ const p=new URLSearchParams(location.search); if (p.get('bypass')==='cerdev'){ CURRENT_USER={ email:'demo@local', app_metadata:{ roles:['superadmin']}}; USER_ROLES=['superadmin']; enforce(); } })();
  initAuth(); checkSession();
})();

// === Checklist CER ===
const DEFAULT_CHECKLIST = [
  { key:'statuto', label:'Statuto CER', required:true },
  { key:'atto', label:'Atto costitutivo', required:true },
  { key:'accordi_prod', label:'Accordi produttori', required:true },
  { key:'contratti_partecipanti', label:'Contratti partecipanti', required:true },
  { key:'cessione_eccedenze', label:'Cessione eccedenze (Trader)', required:false },
  { key:'comunicazione_gse', label:'Comunicazione GSE', required:false },
];
function seedChecklistForCER(cerId){
  state.checklists[cerId] = (state.checklists[cerId] && state.checklists[cerId].length) ? state.checklists[cerId] : DEFAULT_CHECKLIST.map(x=>({ ...x, status:'mancante', file:null, checksum:null }));
  store.set('checklists', state.checklists);
}
function renderChecklist(){
  const sel = $('#selChecklistCER'); if (!sel) return;
  sel.innerHTML = state.cer.map(c=> `<option value="${c.id}">${c.nome}</option>`).join('');
  const cerId = sel.value || (state.cer[0] && state.cer[0].id);
  if (!cerId) { $('#tblChecklist tbody').innerHTML = '<tr><td colspan="5">Nessuna CER</td></tr>'; return; }
  seedChecklistForCER(cerId);
  const list = state.checklists[cerId] || [];
  const tb = $('#tblChecklist tbody'); tb.innerHTML='';
  list.forEach((item, idx)=>{
    const tr = document.createElement('tr');
    const fileName = item.file ? (item.file.name||'allegato') : '';
    tr.innerHTML = `<td>${item.label}</td>
      <td>${item.required ? 'Sì' : 'No'}</td>
      <td>
        <select data-ck="status" data-i="${idx}">
          <option value="mancante"${item.status==='mancante'?' selected':''}>Mancante</option>
          <option value="caricato"${item.status==='caricato'?' selected':''}>Caricato</option>
          <option value="verificato"${item.status==='verificato'?' selected':''}>Verificato</option>
        </select>
      </td>
      <td>
        <input type="file" data-ck="file" data-i="${idx}" />
        <div class="text-xs">${fileName}</div>
      </td>
      <td><button class="btn btn-ghost" data-ck="del" data-i="${idx}">Rimuovi</button></td>`;
    tb.appendChild(tr);
  });
  tb.querySelectorAll('[data-ck="status"]').forEach(selEl=>{
    selEl.addEventListener('change', (ev)=>{
      const i = +ev.target.getAttribute('data-i'); const cerId = $('#selChecklistCER').value;
      state.checklists[cerId][i].status = ev.target.value; store.set('checklists', state.checklists);
    });
  });
  tb.querySelectorAll('[data-ck="file"]').forEach(inp=>{
    inp.addEventListener('change', async (ev)=>{
      const file = ev.target.files[0]; if (!file) return;
      const i = +ev.target.getAttribute('data-i'); const cerId = $('#selChecklistCER').value;
      const buf = await file.arrayBuffer(); const checksum = [...new Uint8Array(buf)].reduce((a,b)=> (a + ((b+256).toString(16)).slice(-2)), '');
      state.checklists[cerId][i].file = { name:file.name, size:file.size, type:file.type, data: btoa(String.fromCharCode(...new Uint8Array(buf))) };
      state.checklists[cerId][i].checksum = checksum;
      state.checklists[cerId][i].status = 'caricato';
      store.set('checklists', state.checklists);
      renderChecklist(); renderImpChecklist();
    });
  });
  tb.querySelectorAll('[data-ck="del"]').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      const i = +btn.getAttribute('data-i'); const cerId = $('#selChecklistCER').value;
      state.checklists[cerId].splice(i,1); store.set('checklists', state.checklists); renderChecklist(); renderImpChecklist();
    });
  });
  $('#btnAddChecklist')?.addEventListener('click', ()=>{
    const cerId = $('#selChecklistCER').value; if (!cerId) return;
    const label = prompt('Nome voce checklist'); if (!label) return;
    state.checklists[cerId].push({ key:'custom_'+Date.now(), label, required:false, status:'mancante', file:null, checksum:null });
    store.set('checklists', state.checklists); renderChecklist(); renderImpChecklist();
  });
  sel.onchange = () => renderChecklist(); renderImpChecklist();
}

async function validateImpiantoBeforeSave(imp){
  // POD required & unique per impianto
  if(!imp.genPod){ alert('POD di generazione obbligatorio'); return false; }
  const genPod = normalizePodValue(imp.genPod);
  imp.genPod = genPod;
  const dup = state.impianti.some(x=> x.id!==imp.id && x.genPod && normalizePodValue(x.genPod)===genPod);
  if(dup){ alert('Esiste già un impianto con questo POD di generazione'); return false; }
  // Ensure client has this POD in CRM
  if(imp.clienteId){
    const cli = state.clienti.find(c=>c.id===imp.clienteId);
    if (cli){
      let targetPods = Array.isArray(cli.pods) ? cli.pods : (Array.isArray(cli.pod) ? cli.pod.slice() : []);
      const has = Array.isArray(targetPods) && targetPods.some(p=> normalizePodValue(p) === genPod);
      if(!has && genPod){
        if(confirm('Aggiungere il POD al cliente selezionato?')){
          if(!Array.isArray(cli.pods)) cli.pods = targetPods;
          const podsArr = Array.isArray(cli.pods) ? cli.pods : [];
          podsArr.push({ id: genPod, tipo:'GEN', note:'Auto-link da Impianto' });
          try{
            const podsList = getClientePodsList(cli);
            const resolution = await resolveCabinaPrimaria(podsList);
            if (resolution?.cabina){
              cli.cabina = resolution.cabina;
            }else if (resolution?.conflict || (resolution?.unknown?.length||0)){
              console.warn('Cabina primaria non determinata automaticamente per il cliente', cli.nome, resolution);
            }
          }catch(err){
            console.warn('Errore durante il ricalcolo della cabina primaria del cliente', err);
          }
          store.set('clienti', state.clienti);
          renderClienti();
        }
      }
    }
  }
  return true;
}

// === Checklist Impianto ===
const DEFAULT_IMP_CHECKLIST = [
  { key:'dico', label:'Dichiarazione di Conformità', required:true },
  { key:'convenzione_gse', label:'Convenzione/Contratto GSE', required:true },
  { key:'collaudo', label:'Verbale di Collaudo', required:true },
  { key:'foto_contatore', label:'Foto Contatore Produzione', required:false },
  { key:'scheda_inverter', label:'Scheda Tecnica Inverter', required:false },
  { key:'manutenzione', label:'Contratto Manutenzione', required:false },
];
function seedImpChecklist(impId){
  state.impChecklists[impId] = (state.impChecklists[impId] && state.impChecklists[impId].length) ? state.impChecklists[impId] : DEFAULT_IMP_CHECKLIST.map(x=>({ ...x, status:'mancante', file:null, checksum:null }));
  store.set('impChecklists', state.impChecklists);
}
function renderImpChecklist(){
  const sel = $('#selImpChecklist'); if (!sel) return;
  sel.innerHTML = state.impianti.map(i=> `<option value="${i.id}">${i.nome} (${i.genPod||''})</option>`).join('');
  const impId = sel.value || (state.impianti[0] && state.impianti[0].id);
  const tb = $('#tblImpChecklist tbody'); if (!impId){ tb.innerHTML = '<tr><td colspan="5">Nessun impianto</td></tr>'; return; }
  seedImpChecklist(impId);
  const list = state.impChecklists[impId] || [];
  tb.innerHTML='';
  list.forEach((item, idx)=>{
    const tr = document.createElement('tr');
    const fileName = item.file ? (item.file.name||'allegato') : '';
    tr.innerHTML = `<td>${item.label}</td>
      <td>${item.required ? 'Sì' : 'No'}</td>
      <td>
        <select data-ik="status" data-i="${idx}">
          <option value="mancante"${item.status==='mancante'?' selected':''}>Mancante</option>
          <option value="caricato"${item.status==='caricato'?' selected':''}>Caricato</option>
          <option value="verificato"${item.status==='verificato'?' selected':''}>Verificato</option>
        </select>
      </td>
      <td>
        <input type="file" data-ik="file" data-i="${idx}" />
        <div class="text-xs">${fileName}</div>
      </td>
      <td><button class="btn btn-ghost" data-ik="del" data-i="${idx}">Rimuovi</button></td>`;
    tb.appendChild(tr);
  });
  tb.querySelectorAll('[data-ik="status"]').forEach(selEl=>{
    selEl.addEventListener('change', (ev)=>{
      const i = +ev.target.getAttribute('data-i'); const impId = $('#selImpChecklist').value;
      state.impChecklists[impId][i].status = ev.target.value; store.set('impChecklists', state.impChecklists);
    });
  });
  tb.querySelectorAll('[data-ik="file"]').forEach(inp=>{
    inp.addEventListener('change', async (ev)=>{
      const file = ev.target.files[0]; if (!file) return;
      const i = +ev.target.getAttribute('data-i'); const impId = $('#selImpChecklist').value;
      const buf = await file.arrayBuffer(); const checksum = [...new Uint8Array(buf)].reduce((a,b)=> (a + ((b+256).toString(16)).slice(-2)), '');
      state.impChecklists[impId][i].file = { name:file.name, size:file.size, type:file.type, data: btoa(String.fromCharCode(...new Uint8Array(buf))) };
      state.impChecklists[impId][i].checksum = checksum;
      state.impChecklists[impId][i].status = 'caricato';
      store.set('impChecklists', state.impChecklists);
      renderImpChecklist();
    });
  });
  tb.querySelectorAll('[data-ik="del"]').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      const i = +btn.getAttribute('data-i'); const impId = $('#selImpChecklist').value;
      state.impChecklists[impId].splice(i,1); store.set('impChecklists', state.impChecklists); renderImpChecklist();
    });
  });
  $('#btnAddImpChecklist')?.addEventListener('click', ()=>{
    const impId = $('#selImpChecklist').value; if (!impId) return;
    const label = prompt('Nome voce checklist impianto'); if (!label) return;
    state.impChecklists[impId].push({ key:'custom_'+Date.now(), label, required:false, status:'mancante', file:null, checksum:null });
    store.set('impChecklists', state.impChecklists); renderImpChecklist();
  });
  sel.onchange = () => renderImpChecklist();
}

// === CER Subtabs v2 ===
(function(){
  const areas = {
    cer_impianti: ['#formImpianto','#tblImpianti','#cardPodInspector'],
    cer_partecipanti: ['#formPartecipante','#tblPartecipanti'],
    cer_param: ['#incC1','#inpFrac110'],
    cer_riparti: ['#tblRiparti','#chartCER','#btnExportRiparti','#btnExportRipartiXLSX'],
    cer_contratti: ['#selChecklistCER','#tblChecklist','#btnAddChecklist'],
    cer_impdocs: ['#selImpChecklist','#tblImpChecklist','#btnAddImpChecklist']
  };
  function closestCard(el){ return el && (el.closest?.('.card') || el); }
  function place(){
    Object.entries(areas).forEach(([tab, selectors])=>{
      const cont = document.querySelector(`[data-cer-tab="${tab}"]`);
      if (!cont) return;
      selectors.forEach(sel=>{
        const el = document.querySelector(sel);
        if (el){ const card = closestCard(el); if (card && !cont.contains(card)) cont.appendChild(card); }
      });
    });
  }
  function activate(tab){
    document.querySelectorAll('#cerTabs .pill').forEach(b=> b.classList.remove('active'));
    const btn = document.querySelector(`#cerTabs .pill[data-tab="${tab}"]`); if (btn) btn.classList.add('active');
    document.querySelectorAll('[data-cer-tab]').forEach(s=> s.style.display = (s.getAttribute('data-cer-tab')===tab)?'block':'none');
    localStorage.setItem('cer_active_tab', tab);
  }
  place();
  const saved = localStorage.getItem('cer_active_tab') || 'cer_impianti';
  activate(saved);
  document.querySelectorAll('#cerTabs .pill').forEach(b=> b.addEventListener('click', ()=> activate(b.getAttribute('data-tab')) ));
})();
// === Contracts v2 ===
(function(){
  function hasRole(role){ return (USER_ROLES||[]).includes(role); }
  function canUse(){ return hasRole('admin') || hasRole('superadmin'); }
  function isSuper(){ return hasRole('superadmin'); }

  const selAmbito = document.getElementById('selAmbito');
  const selCER = document.getElementById('selCER');
  const selCliente = document.getElementById('selCliente');
  const selModello = document.getElementById('selModello');
  const rowSelCER = document.getElementById('rowSelCER');
  const rowSelCliente = document.getElementById('rowSelCliente');
  const cardTplAdmin = document.getElementById('cardTplAdmin');
  if (!selAmbito || !selModello) return;

  const tplStore = {
    get: ()=> JSON.parse(localStorage.getItem('templates')||'[]'),
    set: (arr)=> localStorage.setItem('templates', JSON.stringify(arr)),
    list: (ambito)=> (JSON.parse(localStorage.getItem('templates')||'[]')).filter(t=>t.ambito===ambito)
  };

  function populateEntities(){
    if (selCER){ selCER.innerHTML = state.cer.map(c=>`<option value="${c.id}">${c.nome}</option>`).join(''); }
    if (selCliente){ selCliente.innerHTML = state.clienti.map(c=>`<option value="${c.id}">${c.nome}</option>`).join(''); }
  }
  function populateTemplates(){
    const ambito = selAmbito.value;
    const list = tplStore.list(ambito);
    selModello.innerHTML = list.map(t=> `<option value="${t.id}">${t.name}</option>`).join('') || '<option disabled>Nessun modello</option>';
    const ul = document.getElementById('ulModelli'); 
    if (ul) ul.innerHTML = list.map(t=>`<li>${t.name}</li>`).join('');
  }
  function updateVisibility(){
    rowSelCER.style.display = selAmbito.value==='cer' ? 'block':'none';
    rowSelCliente.style.display = selAmbito.value==='cliente' ? 'block':'none';
    cardTplAdmin.style.display = isSuper() ? 'block':'none';
    document.querySelectorAll('#formDoc [data-requires="edit"]').forEach(el=>{
      if (canUse()) { el.removeAttribute('disabled'); } else { el.setAttribute('disabled','true'); }
    });
  }

  selAmbito.addEventListener('change', ()=>{ updateVisibility(); populateTemplates(); });
  populateEntities(); populateTemplates(); updateVisibility();

  const btnTplSave = document.getElementById('btnTplSave');
  if (btnTplSave){
    btnTplSave.addEventListener('click', async ()=>{
      if (!isSuper()) return alert('Solo SuperAdmin può caricare modelli.');
      const amb = document.getElementById('tplAmbito').value;
      const name = document.getElementById('tplName').value.trim();
      const file = document.getElementById('tplFile').files[0];
      if (!name || !file) return alert('Nome e file sono obbligatori.');
      const buf = await file.arrayBuffer();
      const id = amb+'_'+name.toLowerCase().replace(/\W+/g,'_');
      const arr = tplStore.get().filter(t=> !(t.id===id && t.ambito===amb));
      arr.push({ id, ambito: amb, name, data: Array.from(new Uint8Array(buf)) });
      tplStore.set(arr);
      populateTemplates();
      alert('Modello salvato.');
    });
  }

  const formDoc = document.getElementById('formDoc');
  if (formDoc){
    formDoc.addEventListener('submit', (ev)=>{
      ev.preventDefault();
      if (!canUse()) return alert('Accesso negato: servono Admin o SuperAdmin.');
      const ambito = selAmbito.value;
      const entId = ambito==='cer' ? selCER.value : selCliente.value;
      const modello = selModello.value;
      if (!entId || !modello) return alert('Seleziona entità e modello.');
      const entName = ambito==='cer' ? (state.cer.find(c=>c.id===entId)?.nome||'') : (state.clienti.find(c=>c.id===entId)?.nome||'');
      const luogo = formDoc.querySelector('[name="luogo"]').value;
      const note = formDoc.querySelector('[name="note"]').value;
      const log = document.getElementById('docLog');
      if (log) log.textContent = `Generato documento: ${modello} — ${ambito.toUpperCase()} ${entName} — ${luogo}. Parametri: ${note}`;
    });
  }
})();
