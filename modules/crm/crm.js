(() => {
  'use strict';

  const STORAGE_KEY = 'crm.clients.v1';
  const SELECTED_KEY = 'crm.selectedClient.v1';
  const STORAGE_ROOT = '/data/crm';

  const FIELD_SETS = {
    privato: [
      { key: 'firstName', label: 'Nome', type: 'text', required: true },
      { key: 'lastName', label: 'Cognome', type: 'text', required: true },
      { key: 'taxCode', label: 'Codice Fiscale', type: 'text', required: true, maxLength: 16, uppercase: true },
      { key: 'email', label: 'Email', type: 'email', required: true, lowercase: true, autocomplete: 'email' },
      { key: 'phone', label: 'Telefono', type: 'tel', required: true, inputMode: 'tel' }
    ],
    piva: [
      { key: 'companyName', label: 'Ragione Sociale', type: 'text', required: true },
      { key: 'vatNumber', label: 'P.IVA', type: 'text', required: true, uppercase: true },
      { key: 'email', label: 'Email', type: 'email', required: true, lowercase: true, autocomplete: 'email' },
      { key: 'phone', label: 'Telefono', type: 'tel', required: true, inputMode: 'tel' },
      { key: 'contactPerson', label: 'Referente', type: 'text', required: true }
    ]
  };

  const REQUIRED_ATTACHMENTS = {
    privato: [
      { key: 'documento_identita', label: 'Documento identità' },
      { key: 'tessera_sanitaria', label: 'Tessera sanitaria' },
      { key: 'privacy', label: 'Privacy' },
      { key: 'bolletta', label: 'Bolletta' }
    ],
    piva: [
      { key: 'documento_identita', label: 'Documento identità' },
      { key: 'tessera_sanitaria', label: 'Tessera sanitaria' },
      { key: 'privacy', label: 'Privacy' },
      { key: 'bolletta', label: 'Bolletta' },
      { key: 'visura_cciaa', label: 'Visura CCIAA' }
    ]
  };

  const CLIENT_TYPES = {
    privato: {
      label: 'Cliente Privato',
      fields: FIELD_SETS.privato,
      attachments: REQUIRED_ATTACHMENTS.privato
    },
    piva: {
      label: 'Cliente Partita IVA',
      fields: FIELD_SETS.piva,
      attachments: REQUIRED_ATTACHMENTS.piva
    }
  };

  const state = {
    clients: [],
    selectedId: null
  };

  const els = {};
  let feedbackTimeout = null;
  let skipResetDefault = false;

  document.addEventListener('DOMContentLoaded', init);

  function init() {
    els.newForm = document.getElementById('newClientForm');
    if (!els.newForm) return;

    els.typeSelect = els.newForm.querySelector('[name="tipo"]');
    els.dynamicFields = els.newForm.querySelector('[data-dynamic-fields]');
    els.tableBody = document.querySelector('#clientTable tbody');
    els.emptyList = document.querySelector('[data-empty-list]');
    els.card = document.getElementById('clientCard');
    els.cardEmpty = els.card?.querySelector('[data-empty]') || null;
    els.cardContent = els.card?.querySelector('[data-card-content]') || null;
    els.feedback = els.card?.querySelector('[data-feedback]') || null;

    state.clients = loadClients();
    state.selectedId = restoreSelectedId();

    setupNewClientForm();
    renderClientList();
    renderClientCard();
  }

  function setupNewClientForm() {
    if (!els.newForm) return;
    const defaultType = els.typeSelect?.value || 'privato';
    renderNewClientFields(defaultType);
    els.typeSelect?.addEventListener('change', () => {
      renderNewClientFields(els.typeSelect.value);
    });
    els.newForm.addEventListener('submit', handleNewClientSubmit);
    els.newForm.addEventListener('reset', () => {
      window.setTimeout(() => {
        if (skipResetDefault) {
          skipResetDefault = false;
          if (els.typeSelect) {
            renderNewClientFields(els.typeSelect.value);
          }
          return;
        }
        if (els.typeSelect) {
          els.typeSelect.value = 'privato';
          renderNewClientFields('privato');
        }
      }, 0);
    });
  }

  function renderNewClientFields(type) {
    if (!els.dynamicFields) return;
    const config = CLIENT_TYPES[type] || CLIENT_TYPES.privato;
    els.dynamicFields.innerHTML = '';
    config.fields.forEach(field => {
      const row = document.createElement('div');
      row.className = 'form-row';

      const label = document.createElement('label');
      const input = document.createElement('input');
      const inputId = `new-${field.key}`;
      label.htmlFor = inputId;
      label.textContent = field.label;
      input.id = inputId;
      input.name = field.key;
      input.type = field.type || 'text';
      input.required = Boolean(field.required);
      if (field.maxLength) input.maxLength = field.maxLength;
      if (field.placeholder) input.placeholder = field.placeholder;
      if (field.autocomplete) input.autocomplete = field.autocomplete;
      if (field.inputMode) input.inputMode = field.inputMode;
      if (field.uppercase) input.addEventListener('input', () => { input.value = input.value.toUpperCase(); });
      if (field.lowercase) input.addEventListener('input', () => { input.value = input.value.toLowerCase(); });

      row.append(label, input);
      els.dynamicFields.appendChild(row);
    });
  }

  function handleNewClientSubmit(event) {
    event.preventDefault();
    if (!els.typeSelect) return;
    const type = els.typeSelect.value;
    const config = CLIENT_TYPES[type] || CLIENT_TYPES.privato;
    const fd = new FormData(els.newForm);
    const details = {};
    config.fields.forEach(field => {
      details[field.key] = sanitizeInput(fd.get(field.key), field);
    });

    const now = new Date().toISOString();
    const client = {
      id: createId(),
      type,
      details,
      attachments: {},
      createdAt: now,
      updatedAt: now
    };

    state.clients.push(client);
    state.selectedId = client.id;
    persist();

    skipResetDefault = true;
    els.newForm.reset();
    if (els.typeSelect) {
      els.typeSelect.value = type;
      renderNewClientFields(type);
    }

    renderClientList();
    renderClientCard();
    flashFeedback('Cliente creato correttamente.');
  }

  function loadClients() {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (!stored) return [];
      const parsed = JSON.parse(stored);
      if (!Array.isArray(parsed)) return [];
      return parsed.map(normalizeClient).filter(Boolean);
    } catch (e) {
      console.error('CRM load error', e);
      return [];
    }
  }

  function normalizeClient(raw) {
    if (!raw) return null;
    const type = raw.type === 'piva' ? 'piva' : 'privato';
    const config = CLIENT_TYPES[type] || CLIENT_TYPES.privato;
    const details = {};
    const sourceDetails = typeof raw.details === 'object' && raw.details ? raw.details : raw;
    config.fields.forEach(field => {
      details[field.key] = sanitizeInput(sourceDetails[field.key], field, true);
    });
    const attachments = (raw.attachments && typeof raw.attachments === 'object') ? raw.attachments : {};
    return {
      id: raw.id || createId(),
      type,
      details,
      attachments,
      createdAt: raw.createdAt || new Date().toISOString(),
      updatedAt: raw.updatedAt || raw.createdAt || new Date().toISOString()
    };
  }

  function restoreSelectedId() {
    const stored = localStorage.getItem(SELECTED_KEY);
    if (stored && state.clients.some(c => c.id === stored)) {
      return stored;
    }
    return state.clients[0]?.id || null;
  }

  function persist() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.clients));
    if (state.selectedId) {
      localStorage.setItem(SELECTED_KEY, state.selectedId);
    } else {
      localStorage.removeItem(SELECTED_KEY);
    }
  }

  function renderClientList() {
    if (!els.tableBody) return;
    els.tableBody.innerHTML = '';

    const sorted = state.clients.slice().sort((a, b) => {
      return computeDisplayName(a).localeCompare(computeDisplayName(b), 'it', { sensitivity: 'base' });
    });

    if (!sorted.length) {
      if (els.emptyList) els.emptyList.classList.remove('hidden');
      return;
    }
    if (els.emptyList) els.emptyList.classList.add('hidden');

    sorted.forEach(client => {
      const tr = document.createElement('tr');
      tr.dataset.id = client.id;
      if (client.id === state.selectedId) tr.classList.add('selected');

      const nameCell = document.createElement('td');
      nameCell.textContent = computeDisplayName(client) || '—';

      const typeCell = document.createElement('td');
      typeCell.textContent = CLIENT_TYPES[client.type]?.label || '';

      const emailCell = document.createElement('td');
      emailCell.textContent = getDetail(client, 'email') || '—';

      const phoneCell = document.createElement('td');
      phoneCell.textContent = getDetail(client, 'phone') || '—';

      const statusCell = document.createElement('td');
      const statusWrap = document.createElement('div');
      statusWrap.className = 'status-wrapper';
      const indicator = document.createElement('span');
      indicator.className = 'traffic-light';
      const { total, completed } = computeAttachmentState(client);
      if (total > 0 && completed === total) {
        indicator.classList.add('status-green');
        indicator.title = 'Tutti i documenti caricati';
        indicator.setAttribute('aria-label', 'Tutti i documenti caricati');
      } else {
        indicator.classList.add('status-red');
        indicator.title = 'Documenti mancanti';
        indicator.setAttribute('aria-label', 'Documenti mancanti');
      }
      const statusText = document.createElement('span');
      statusText.className = 'status-text';
      statusText.textContent = total ? `${completed}/${total}` : '0/0';
      statusWrap.append(indicator, statusText);
      statusCell.appendChild(statusWrap);

      const actionsCell = document.createElement('td');
      actionsCell.className = 'actions';
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'btn secondary';
      openBtn.textContent = 'Apri';
      openBtn.addEventListener('click', () => {
        selectClient(client.id);
      });
      actionsCell.appendChild(openBtn);

      tr.append(nameCell, typeCell, emailCell, phoneCell, statusCell, actionsCell);
      els.tableBody.appendChild(tr);
    });
  }

  function selectClient(id) {
    if (state.selectedId === id) return;
    state.selectedId = id;
    persist();
    renderClientList();
    renderClientCard();
  }

  function renderClientCard() {
    if (!els.card || !els.cardEmpty || !els.cardContent) return;
    if (!state.selectedId || !state.clients.some(c => c.id === state.selectedId)) {
      state.selectedId = state.clients[0]?.id || null;
      persist();
    }
    const client = state.clients.find(c => c.id === state.selectedId);
    if (!client) {
      els.cardEmpty.classList.remove('hidden');
      els.cardContent.classList.add('hidden');
      return;
    }

    els.cardEmpty.classList.add('hidden');
    els.cardContent.classList.remove('hidden');

    const titleEl = els.cardContent.querySelector('[data-client-title]');
    if (titleEl) titleEl.textContent = computeDisplayName(client) || 'Cliente';

    const typeEl = els.cardContent.querySelector('[data-client-type]');
    if (typeEl) typeEl.textContent = CLIENT_TYPES[client.type]?.label || '';

    const createdEl = els.cardContent.querySelector('[data-client-created]');
    if (createdEl) createdEl.textContent = formatDate(client.createdAt);

    const updatedEl = els.cardContent.querySelector('[data-client-updated]');
    if (updatedEl) updatedEl.textContent = formatDate(client.updatedAt);

    const statusEl = els.cardContent.querySelector('[data-card-attachments-status]');
    if (statusEl) {
      statusEl.classList.remove('status-green', 'status-red', 'status-amber');
      const { total, completed } = computeAttachmentState(client);
      if (total > 0 && completed === total) {
        statusEl.classList.add('status-green');
        statusEl.title = 'Tutti i documenti caricati';
        statusEl.setAttribute('aria-label', 'Tutti i documenti caricati');
      } else {
        statusEl.classList.add('status-red');
        statusEl.title = 'Documenti mancanti';
        statusEl.setAttribute('aria-label', 'Documenti mancanti');
      }
    }

    renderDetailsForm(client);
    renderAttachments(client);
    setEditing(false);

    const cardEl = els.card;
    if (!cardEl.dataset.activeTab) cardEl.dataset.activeTab = 'details';
    updateTabs(cardEl);

    const btnEdit = document.getElementById('btnEditClient');
    const btnSave = document.getElementById('btnSaveClient');
    const btnDelete = document.getElementById('btnDeleteClient');
    const form = document.getElementById('clientDetailsForm');

    if (btnEdit) {
      btnEdit.disabled = false;
      btnEdit.onclick = () => {
        setEditing(true);
      };
    }
    if (btnSave) {
      btnSave.disabled = true;
      btnSave.onclick = evt => {
        evt.preventDefault();
        if (!btnSave.disabled) {
          saveClientDetails(client.id);
        }
      };
    }
    if (btnDelete) {
      btnDelete.onclick = () => {
        if (confirm('Eliminare il cliente selezionato?')) {
          deleteClient(client.id);
        }
      };
    }
    if (form) {
      form.onsubmit = evt => {
        evt.preventDefault();
        if (btnSave && !btnSave.disabled) {
          saveClientDetails(client.id);
        }
      };
    }

    els.card.querySelectorAll('.tab-btn').forEach(btn => {
      btn.onclick = () => {
        cardEl.dataset.activeTab = btn.dataset.tab;
        updateTabs(cardEl);
      };
    });
  }

  function renderDetailsForm(client) {
    const form = document.getElementById('clientDetailsForm');
    if (!form) return;
    form.innerHTML = '';
    const config = CLIENT_TYPES[client.type] || CLIENT_TYPES.privato;
    config.fields.forEach(field => {
      const row = document.createElement('div');
      row.className = 'form-row';
      const label = document.createElement('label');
      const input = document.createElement('input');
      const inputId = `detail-${field.key}`;
      label.htmlFor = inputId;
      label.textContent = field.label;
      input.id = inputId;
      input.name = field.key;
      input.type = field.type || 'text';
      input.required = Boolean(field.required);
      if (field.maxLength) input.maxLength = field.maxLength;
      if (field.autocomplete) input.autocomplete = field.autocomplete;
      if (field.inputMode) input.inputMode = field.inputMode;
      if (field.placeholder) input.placeholder = field.placeholder;
      if (field.uppercase) input.addEventListener('input', () => { input.value = input.value.toUpperCase(); });
      if (field.lowercase) input.addEventListener('input', () => { input.value = input.value.toLowerCase(); });
      input.value = client.details?.[field.key] || '';
      input.disabled = true;
      row.append(label, input);
      form.appendChild(row);
    });
  }

  function renderAttachments(client) {
    const container = els.cardContent?.querySelector('[data-attachments]');
    if (!container) return;
    container.innerHTML = '';
    const required = REQUIRED_ATTACHMENTS[client.type] || [];
    if (!required.length) {
      const empty = document.createElement('p');
      empty.textContent = 'Nessun documento obbligatorio configurato.';
      container.appendChild(empty);
      return;
    }
    required.forEach(doc => {
      const entry = client.attachments?.[doc.key];
      const item = document.createElement('div');
      item.className = 'attachment-item';

      const info = document.createElement('div');
      info.className = 'attachment-info';
      const status = document.createElement('span');
      status.className = 'traffic-light';
      if (entry) {
        status.classList.add('status-green');
        status.title = 'Documento caricato';
      } else {
        status.classList.add('status-red');
        status.title = 'Documento assente';
      }
      const label = document.createElement('div');
      label.className = 'attachment-label';
      label.textContent = doc.label;
      const meta = document.createElement('div');
      meta.className = 'attachment-meta';
      if (entry) {
        meta.textContent = `${entry.name} · ${formatSize(entry.size)} · Caricato il ${formatDate(entry.uploadedAt)}`;
      } else {
        meta.classList.add('missing');
        meta.textContent = 'Nessun file caricato';
      }
      info.append(status, label, meta);

      const actions = document.createElement('div');
      actions.className = 'attachment-actions';
      const uploadBtn = document.createElement('button');
      uploadBtn.type = 'button';
      uploadBtn.className = 'btn secondary';
      uploadBtn.dataset.upload = doc.key;
      uploadBtn.textContent = 'Upload';
      actions.appendChild(uploadBtn);

      if (entry) {
        const downloadLink = document.createElement('a');
        downloadLink.className = 'btn secondary';
        downloadLink.textContent = 'Scarica';
        downloadLink.href = entry.dataUrl;
        downloadLink.download = entry.name || `${doc.key}.dat`;
        downloadLink.target = '_blank';
        actions.appendChild(downloadLink);

        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'btn secondary';
        removeBtn.dataset.remove = doc.key;
        removeBtn.textContent = 'Rimuovi';
        actions.appendChild(removeBtn);
      }

      const fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.dataset.fileInput = doc.key;
      fileInput.style.display = 'none';
      actions.appendChild(fileInput);

      item.append(info, actions);
      container.appendChild(item);
    });

    container.querySelectorAll('button[data-upload]').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.upload;
        const input = btn.parentElement?.querySelector(`input[data-file-input="${key}"]`);
        if (input) input.click();
      });
    });

    container.querySelectorAll('input[data-file-input]').forEach(input => {
      input.addEventListener('change', event => {
        const file = event.target.files?.[0];
        if (file) {
          handleAttachmentUpload(client.id, input.dataset.fileInput, file);
        }
        input.value = '';
      });
    });

    container.querySelectorAll('button[data-remove]').forEach(btn => {
      btn.addEventListener('click', () => {
        handleAttachmentRemove(client.id, btn.dataset.remove);
      });
    });
  }

  function setEditing(enabled) {
    const form = document.getElementById('clientDetailsForm');
    const btnSave = document.getElementById('btnSaveClient');
    const btnEdit = document.getElementById('btnEditClient');
    if (!form) return;
    form.querySelectorAll('input, select, textarea').forEach(el => {
      el.disabled = !enabled;
    });
    if (btnSave) btnSave.disabled = !enabled;
    if (btnEdit) btnEdit.disabled = enabled;
    els.card.dataset.editing = enabled ? 'true' : 'false';
    if (enabled) {
      const first = form.querySelector('input');
      if (first) {
        window.setTimeout(() => first.focus(), 0);
      }
    }
  }

  function saveClientDetails(clientId) {
    const client = state.clients.find(c => c.id === clientId);
    const form = document.getElementById('clientDetailsForm');
    if (!client || !form) return;
    if (!form.reportValidity()) return;
    const config = CLIENT_TYPES[client.type] || CLIENT_TYPES.privato;
    const fd = new FormData(form);
    config.fields.forEach(field => {
      client.details[field.key] = sanitizeInput(fd.get(field.key), field);
    });
    client.updatedAt = new Date().toISOString();
    persist();
    renderClientList();
    renderClientCard();
    flashFeedback('Scheda cliente aggiornata.');
  }

  function deleteClient(clientId) {
    const idx = state.clients.findIndex(c => c.id === clientId);
    if (idx === -1) return;
    state.clients.splice(idx, 1);
    if (state.selectedId === clientId) {
      state.selectedId = state.clients[0]?.id || null;
    }
    persist();
    renderClientList();
    renderClientCard();
    if (state.selectedId) {
      flashFeedback('Cliente eliminato.');
    } else if (els.feedback) {
      hideFeedback();
    }
  }

  function handleAttachmentUpload(clientId, key, file) {
    const client = state.clients.find(c => c.id === clientId);
    if (!client) return;
    const required = REQUIRED_ATTACHMENTS[client.type] || [];
    const doc = required.find(d => d.key === key);
    if (!doc) {
      flashFeedback('Tipo di documento non valido.', true);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (!client.attachments || typeof client.attachments !== 'object') {
        client.attachments = {};
      }
      const safeName = sanitizeFileName(file.name);
      const path = `${STORAGE_ROOT}/${clientId}/${Date.now()}_${safeName}`;
      client.attachments[key] = {
        name: file.name,
        size: file.size,
        type: file.type,
        uploadedAt: new Date().toISOString(),
        dataUrl: reader.result,
        path
      };
      client.updatedAt = new Date().toISOString();
      persist();
      renderClientList();
      renderClientCard();
      flashFeedback(`${doc.label} caricato correttamente.`);
    };
    reader.onerror = () => {
      console.error('Upload allegato fallito');
      flashFeedback('Errore durante il caricamento dell\'allegato.', true);
    };
    reader.readAsDataURL(file);
  }

  function handleAttachmentRemove(clientId, key) {
    const client = state.clients.find(c => c.id === clientId);
    if (!client || !client.attachments) return;
    const required = REQUIRED_ATTACHMENTS[client.type] || [];
    const doc = required.find(d => d.key === key);
    delete client.attachments[key];
    client.updatedAt = new Date().toISOString();
    persist();
    renderClientList();
    renderClientCard();
    if (doc) {
      flashFeedback(`${doc.label} rimosso.`);
    } else {
      flashFeedback('Allegato rimosso.');
    }
  }

  function updateTabs(card) {
    const active = card.dataset.activeTab || 'details';
    card.querySelectorAll('.tab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === active);
    });
    card.querySelectorAll('.tab-panel').forEach(panel => {
      panel.classList.toggle('active', panel.dataset.panel === active);
    });
  }

  function computeDisplayName(client) {
    if (!client) return '';
    const details = client.details || {};
    if (client.type === 'piva') {
      return details.companyName || details.ragioneSociale || details.email || 'Cliente P.IVA';
    }
    const parts = [details.firstName, details.lastName].filter(Boolean);
    const fullName = parts.join(' ').trim();
    return fullName || details.email || 'Cliente';
  }

  function computeAttachmentState(client) {
    const required = REQUIRED_ATTACHMENTS[client.type] || [];
    const attachments = client.attachments || {};
    let completed = 0;
    required.forEach(doc => {
      const entry = attachments[doc.key];
      if (entry && entry.dataUrl) completed++;
    });
    return { total: required.length, completed };
  }

  function sanitizeInput(value, field, allowEmpty = false) {
    if (value == null) return allowEmpty ? '' : '';
    let output = typeof value === 'string' ? value.trim() : String(value || '');
    if (field?.uppercase) output = output.toUpperCase();
    if (field?.lowercase) output = output.toLowerCase();
    return output;
  }

  function getDetail(client, key) {
    return client?.details?.[key] || '';
  }

  function formatDate(isoString) {
    if (!isoString) return '—';
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' });
  }

  function formatSize(bytes) {
    if (typeof bytes !== 'number' || Number.isNaN(bytes)) return '';
    const units = ['B', 'KB', 'MB', 'GB'];
    let size = bytes;
    let unitIdx = 0;
    while (size >= 1024 && unitIdx < units.length - 1) {
      size /= 1024;
      unitIdx++;
    }
    const decimals = unitIdx === 0 ? 0 : 1;
    return `${size.toFixed(decimals)} ${units[unitIdx]}`;
  }

  function sanitizeFileName(name) {
    if (!name) return 'documento.dat';
    const normalized = name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9.\- _]/g, '');
    const lastDot = normalized.lastIndexOf('.');
    const rawName = lastDot > 0 ? normalized.slice(0, lastDot) : normalized;
    const ext = lastDot > 0 ? normalized.slice(lastDot + 1) : 'dat';
    const safeName = rawName.trim().replace(/\s+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
    const safeExt = ext.toLowerCase().replace(/[^a-z0-9]/g, '') || 'dat';
    return `${(safeName || 'documento').toLowerCase()}.${safeExt}`;
  }

  function createId() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return `cli_${Math.random().toString(36).slice(2, 10)}`;
  }

  function flashFeedback(message, isError = false) {
    if (!els.feedback) return;
    els.feedback.textContent = message;
    els.feedback.classList.toggle('error', Boolean(isError));
    els.feedback.classList.add('show');
    if (feedbackTimeout) window.clearTimeout(feedbackTimeout);
    feedbackTimeout = window.setTimeout(() => {
      hideFeedback();
    }, 4000);
  }

  function hideFeedback() {
    if (!els.feedback) return;
    els.feedback.textContent = '';
    els.feedback.classList.remove('show', 'error');
  }
})();
