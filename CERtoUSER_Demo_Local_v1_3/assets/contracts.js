/* Modelli testuali (sintetici) */
window.CERTemplates = {
  statuto: `STATUTO DELL'ASSOCIAZIONE RICONOSCIUTA "CER — {LICENZANTE}"
Luogo/Data: {LUOGO}
Art. 1 — Denominazione e sede
È costituita l'Associazione riconosciuta denominata "Comunità Energetica Rinnovabile {LICENZANTE}".
Art. 2 — Scopo e attività
La CER persegue la condivisione dell'energia e l'ottimizzazione dei benefici economici per i membri.
Art. 3 — Riparto incentivi e governance
I produttori e i partecipanti aderiscono al riparto incentivi secondo deliberazioni assembleari (es. 85/15 o 80/20) e al regolamento interno.
Art. 4 — Patrimonio e bilancio (...)
Art. 5 — Organi: Assemblea, Direttivo, Presidente, Tesoriere (...)
Art. 6 — Ammissione, recesso ed esclusione dei membri (...)
Art. 7 — Scioglimento (...)`,

  regolamento: `REGOLAMENTO INTERNO CER "{LICENZANTE}"
Luogo/Data: {LUOGO}
1. Ammissibilità membri, adesione, privacy, tracciabilità POD.
2. Conferimento dati di consumo, geolocalizzazione impianti, mappatura POD↔Cabina.
3. Quota condivisa (%), riparto incentivi (Prod / Prosumer / CER) e criteri di assegnazione.
4. Quota eccedentaria: gestione e vendita a trader (es. OMNIA ENERGIA S.p.A.).
5. Rendicontazione mensile, pagamenti trimestrali, penali per ritardi.
6. Durata (20 anni), continuità in caso di cessione impianti.
7. Allegati tecnici e check-list adempimenti GSE/ARERA.`,

  franchising: `CONTRATTO DI FRANCHISING — MARCHIO "CERtoUSER"
Tra: {LICENZANTE} (il "Licenziante") e {LICENZIATARIO} (il "Licenziatario").
Luogo/Data: {LUOGO}
Art. 1 — Oggetto: concessione in uso del marchio "CERtoUSER" con esclusiva per cabina primaria.
Art. 2 — Corrispettivi: canone annuo fisso € 3.000 + IVA; royalty 2% sui ricavi GSE della CER.
Art. 3 — Manuale operativo e formazione; strumenti software e contratti inclusi.
Art. 4 — Durata 5+5 anni; recesso; penali; IP e divieti.
Allegato: "MARCHIO".`,

  marchio: `ALLEGATO "MARCHIO" — LINEE GUIDA GRAFICHE
Marchio: "CERtoUSER" — Pantone green/white/black. Uso su sfondo scuro/chiaro, clear-space, min-size, versioni orizzontale/verticale. Vietata alterazione.
File sorgente: logo.svg.`,

  partecipazione: `CONTRATTO DI PARTECIPAZIONE ATIPICA ALLA CER
Tra {LICENZANTE} (Promotore) e {LICENZIATARIO} (Partecipante).
Luogo/Data: {LUOGO}
Importo partecipazione: [€] — Rendimento: [5,5% annuo] o fisso [€]/[anni].
Durata: 20 anni; rendicontazione mensile; pagamento trimestrale.
Riparto incentivi secondo regolamento CER; clausole Art. 1341 c.c. e 2343 c.c.
Penali e continuità in caso di cessione impianti.`,

  canvass: `CANVASS DI ADESIONE PRODUTTORE ALLA CER "{LICENZANTE}"
Luogo/Data: {LUOGO}
Riparto incentivi: 80% Produttore / 20% CER.
Impianto n. 1: Potenza 150 kWp (estendibile fino a 999 kWp).
Trader: OMNIA ENERGIA S.p.A.
Nota: consumi aggiornati degli aderenti non ancora disponibili; riserva di valutazione.`
};

function generateDocxFromTemplate(key, data){
  const { Document, Packer, Paragraph, TextRun } = window.docx;
  const raw = (window.CERTemplates[key]||'').replaceAll('{LICENZANTE}', data.licenziante||'')
                                           .replaceAll('{LICENZIATARIO}', data.licenziatario||'')
                                           .replaceAll('{LUOGO}', data.luogo||'');
  const paragraphs = raw.split('\n').map(line => new Paragraph({ children:[ new TextRun({ text: line }) ] }));
  const doc = new Document({ sections:[{ properties:{}, children: paragraphs }] });
  return Packer.toBlob(doc);
}
window.CERContracts = { generateDocxFromTemplate };
