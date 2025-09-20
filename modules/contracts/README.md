# Contracts/Templates Module (v1)

This folder adds **contract templates generation** for new CER activations.

## What you get
- **contracts.html** – UI to manage templates and generate filled documents
- **contracts.js** – Logic (role gating, placeholders, preview, print/export, import/export templates)
- **contracts.css** – Styles + print CSS
- **templates/** – 3 starter templates (HTML, with `{{placeholders}}`)
- **templates.json** – Template registry (metadata)

## Roles
- **SuperAdmin**: can import/export templates, create/update/delete local templates, define placeholders.
- **Admin**: can fill data and generate documents from available templates.
- **Viewer/Other**: read-only preview (no export).

> The module is pure front-end (no backend). It assumes your app exposes the current user's role via:
> ```js
> window.CERTOUSER_IDENTITY = { role: "SuperAdmin" | "Admin" | "Viewer", email: "..." }
> ```
> If not present, it falls back to **Viewer**.

## How to integrate
1. **Copy folder** `Contracts_Templates_Module_v1` into your project (suggested: `/modules/contracts/`).  
2. **Link it from your Hub** (e.g., add a tile/button):
   ```html
   <a href="/modules/contracts/contracts.html" class="tile">Contratti & Modelli</a>
   ```
3. (Optional) If your Hub sets the role dynamically, assign before navigation:
   ```js
   // Example: set role after Netlify Identity login
   window.CERTOUSER_IDENTITY = { role: "SuperAdmin", email: "you@domain.tld" };
   ```
4. Deploy to Netlify as usual.

## Working with templates
- Templates are simple **HTML** files with **mustache-like placeholders**: `{PLACEHOLDER_CODE}`.
- Include **only inline CSS** inside the template (no external requests).
- Use the **Placeholders** panel to define default values and helper descriptions.
- Use **Export → Print to PDF** for a signed-ready PDF, or **Download HTML** for editing.
- SuperAdmin can **Import Template (.html)** or **Import Template Pack (.json)**.

## Starter placeholders (you can extend them)
- `CER_NAME`, `CER_CF`, `CER_PEC`, `CER_ADDRESS`, `CER_COMUNE`, `CER_PROV`, `CER_CAP`
- `CABINA_PRIMARIA`, `POD_CER`, `DATA_COSTITUZIONE`
- `PRODUTTORE_MAX55`, `PROSUMER_MAX50`, `CTUSER_QUOTA_15`, `RIPARTO_RESIDUALE_CONSUMER`
- `VT_LORDO_BASE`, `QS_15_FLAG`
- `TRADER_RAGIONE_SOCIALE`, `TRADER_PIVA`
- Referenti: `REFERENTE_NOME`, `REFERENTE_EMAIL`, `REFERENTE_TEL`

## Notes
- Files are stored in **browser memory** (localStorage). Nothing is uploaded off-device.
- To use your **official Word/PDF templates**, convert them to HTML (one-time), keep styles inline,
  and import the HTML here. You can still export to PDF via browser print.
- If you later add a storage backend, the module exposes simple hooks (`loadTemplates`, `saveTemplates`)
  you can connect to Firestore/Storage or your API.

— Generated on 2025-09-19.
