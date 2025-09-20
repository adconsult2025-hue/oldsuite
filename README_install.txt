CERtoUSER Suite — ADDON Contratto Servizi (v1)
=================================================
Cartelle incluse:
- /assets/templates/contratti/ → template DOCX/HTML + schema + esempio payload (+ PDF sample)
- /data/models/contracts/models.json → registro modelli (aggiungilo alla Suite)

Installazione (Netlify: drag&drop ZIP):
1) Scompatta lo ZIP nella radice del sito (verrà creata/aggiornata la cartella /assets e /data).
2) Assicurati che la pagina SuperAdmin legga '/data/models/contracts/models.json' e mostri il modello con id 'contratto_servizi_certouser_v1'.
3) In SuperAdmin → Modelli, abilita i ruoli 'SuperAdmin' e 'Admin', verifica i path dei file.
4) Opzionale: compila 'Impostazioni Fornitore' (sede, P.IVA, PEC, legale rapp.) per autopopolare i campi.

Uso:
- Scheda CER → Contratti → 'Genera da modello' → seleziona 'Contratto Servizi CERTOUSER v1.0'.
- Anteprima HTML → Export PDF → archivia in data-room della CER.

Nota:
I link generati in chat possono scadere: conserva questo ZIP nel tuo storage (es. /assets/templates/contratti/).