param(
  [Parameter(Mandatory=$true)] [string]$Bucket,
  [string]$Project,
  [string]$ServiceAccountName = "ctu-uploader",
  [switch]$CreateFunctions,
  [switch]$Deploy
)

$ErrorActionPreference = "Stop"

function Need-Cmd([string]$cmd){
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
    throw "Comando richiesto non trovato: $cmd"
  }
}

Write-Host "=== Controlli preliminari ===" -ForegroundColor Cyan
Need-Cmd gcloud
Need-Cmd netlify
Need-Cmd npm

if (-not $Project -or $Project -eq "") {
  $Project = (& gcloud config get-value project) 2>$null
  if (-not $Project -or $Project -eq "(unset)") {
    throw "Progetto GCP non impostato. Esegui 'gcloud init' o specifica -Project <id-progetto>."
  }
}
Write-Host "Progetto GCP: $Project" -ForegroundColor Yellow

# Cartelle di lavoro
New-Item -ItemType Directory -Force -Path ".netlify" | Out-Null
New-Item -ItemType Directory -Force -Path "netlify/functions" | Out-Null

$saEmail = "$ServiceAccountName@$Project.iam.gserviceaccount.com"
$keyPath = ".netlify/gcp_service_account.json"

Write-Host "=== Service Account ===" -ForegroundColor Cyan
# Crea SA se non esiste
$exists = (& gcloud iam service-accounts list --project $Project --format="value(email)" | Where-Object { $_ -eq $saEmail })
if (-not $exists) {
  & gcloud iam service-accounts create $ServiceAccountName --project $Project --display-name "CTU Netlify Uploader" | Out-Null
  Write-Host "Creato SA: $saEmail"
} else {
  Write-Host "SA già esistente: $saEmail"
}

# Crea o rigenera la chiave JSON (sovrascrive se presente)
if (Test-Path $keyPath) { Remove-Item $keyPath -Force }
& gcloud iam service-accounts keys create $keyPath --iam-account $saEmail --project $Project | Out-Null
Write-Host "Chiave salvata in $keyPath"

Write-Host "=== Bucket & permessi ===" -ForegroundColor Cyan
# Assicurati che il bucket esista
$bucketExists = $false
try {
  & gcloud storage buckets describe gs://$Bucket --project $Project | Out-Null
  $bucketExists = $true
} catch { $bucketExists = $false }

if (-not $bucketExists) {
  Write-Host "Creo bucket gs://$Bucket (multi-region EU di default)..." -ForegroundColor Yellow
  & gcloud storage buckets create gs://$Bucket --project $Project --location=EU | Out-Null
}

# Concedi al SA il ruolo storage.objectAdmin sul bucket
& gcloud storage buckets add-iam-policy-binding gs://$Bucket `
  --member="serviceAccount:$saEmail" `
  --role="roles/storage.objectAdmin" `
  --project $Project | Out-Null
Write-Host "Concesso roles/storage.objectAdmin a $saEmail su gs://$Bucket"

Write-Host "=== Variabili Netlify ===" -ForegroundColor Cyan
$svcJson = Get-Content $keyPath -Raw
& netlify env:set GCP_SERVICE_ACCOUNT_JSON $svcJson | Out-Null
& netlify env:set GCS_BUCKET $Bucket | Out-Null
& netlify env:set ALLOWED_ORIGIN "https://suite.certouser.it" | Out-Null
Write-Host "Impostate: GCP_SERVICE_ACCOUNT_JSON, GCS_BUCKET, ALLOWED_ORIGIN"

if ($CreateFunctions) {
  Write-Host "=== Scrittura funzioni Netlify e netlify.toml ===" -ForegroundColor Cyan

  # Funzione: firma URL di upload verso GCS
  @"
const {{Storage}} = require('@google-cloud/storage');

function getStorage() {{
  const key = process.env.GCP_SERVICE_ACCOUNT_JSON;
  if (!key) throw new Error('GCP_SERVICE_ACCOUNT_JSON missing');
  const creds = JSON.parse(key);
  return new Storage({{ credentials: creds }});
}}

exports.handler = async (event) => {{
  try {{
    // CORS preflight
    if (event.httpMethod === 'OPTIONS') {{
      return {{
        statusCode: 204,
        headers: {{
          'Access-Control-Allow-Origin': process.env.ALLOWED_ORIGIN || '*',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Allow-Methods': 'POST, OPTIONS'
        }},
        body: ''
      }};
    }}

    if (event.httpMethod !== 'POST') return {{ statusCode: 405, body: 'Method Not Allowed' }};

    const corsHeaders = {{ 'Access-Control-Allow-Origin': process.env.ALLOWED_ORIGIN || '*' }};
    const {{ cerId, filename, contentType = 'application/pdf' }} = JSON.parse(event.body || '{{}}');
    if (!cerId || !filename) return {{ statusCode: 400, headers: corsHeaders, body: 'cerId and filename required' }};

    const bucketName = process.env.GCS_BUCKET;
    if (!bucketName) throw new Error('GCS_BUCKET missing');

    const storage = getStorage();
    const filePath = `cer/${{cerId}}/docs/${{filename}}`;

    const [url] = await storage.bucket(bucketName).file(filePath).getSignedUrl({{
      version: 'v4',
      action: 'write',
      expires: Date.now() + 10 * 60 * 1000,
      contentType
    }});

    const publicUrl = `https://storage.googleapis.com/${{bucketName}}/${{filePath}}`;
    return {{ statusCode: 200, headers: corsHeaders, body: JSON.stringify({{ uploadUrl: url, publicUrl }}) }};
  }} catch (e) {{
    return {{ statusCode: 500, body: e.message }};
  }}
}};
"@ | Set-Content -Encoding UTF8 .\netlify\functions\sign-gcs-upload.js

  # Funzione: registra metadati documento in docs.json nel bucket
  @"
const {{Storage}} = require('@google-cloud/storage');

function getStorage() {{
  const key = process.env.GCP_SERVICE_ACCOUNT_JSON;
  if (!key) throw new Error('GCP_SERVICE_ACCOUNT_JSON missing');
  const creds = JSON.parse(key);
  return new Storage({{ credentials: creds }});
}}

async function readJson(storage, bucket, path) {{
  try {{
    const [buf] = await storage.bucket(bucket).file(path).download();
    return JSON.parse(buf.toString('utf8'));
  }} catch (_) {{
    return {{ documents: [] }};
  }}
}}

exports.handler = async (event) => {{
  try {{
    if (event.httpMethod === 'OPTIONS') {{
      return {{
        statusCode: 204,
        headers: {{
          'Access-Control-Allow-Origin': process.env.ALLOWED_ORIGIN || '*',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Allow-Methods': 'POST, OPTIONS'
        }},
        body: ''
      }};
    }}

    if (event.httpMethod !== 'POST') return {{ statusCode: 405, body: 'Method Not Allowed' }};

    const corsHeaders = {{ 'Access-Control-Allow-Origin': process.env.ALLOWED_ORIGIN || '*' }};
    const body = JSON.parse(event.body || '{{}}');
    const {{ cerId, meta }} = body;
    if (!cerId || !meta) return {{ statusCode: 400, headers: corsHeaders, body: 'cerId and meta required' }};

    const bucket = process.env.GCS_BUCKET;
    const storage = getStorage();

    const docsPath = `cer/${{cerId}}/docs/docs.json`;
    const json = await readJson(storage, bucket, docsPath);
    json.documents = Array.isArray(json.documents) ? json.documents : [];

    const id = meta.id || `${{meta.type || 'documento'}}_${{Date.now()}}`;
    const entry = {{ ...meta, id }};
    json.documents = json.documents.filter(d => d.id !== id);
    json.documents.push(entry);
    json.documents.sort((a,b)=>String(b.date_iso||'').localeCompare(String(a.date_iso||'')));

    const file = storage.bucket(bucket).file(docsPath);
    await file.save(Buffer.from(JSON.stringify(json, null, 2), 'utf8'), {{ contentType: 'application/json' }});

    return {{ statusCode: 200, headers: corsHeaders, body: JSON.stringify({{ ok: true, id }}) }};
  }} catch (e) {{
    return {{ statusCode: 500, body: e.message }};
  }}
}};
"@ | Set-Content -Encoding UTF8 .\netlify\functions\register-doc.js

  # netlify.toml (senza BOM)
  @"
[build]
  functions = "netlify/functions"
  publish   = "."

[[redirects]]
  from = "/api/sign-gcs-upload"
  to   = "/.netlify/functions/sign-gcs-upload"
  status = 200

[[redirects]]
  from = "/api/register-doc"
  to   = "/.netlify/functions/register-doc"
  status = 200
"@ | Set-Content -NoNewline -Encoding UTF8 .\netlify.toml

  # package.json minimo + dipendenza
  if (-not (Test-Path .\package.json)) {
    npm init -y | Out-Null
  }
  npm install @google-cloud/storage | Out-Null

  Write-Host "Funzioni e netlify.toml generati." -ForegroundColor Green
}

if ($Deploy) {
  Write-Host "=== Deploy Netlify (prod) ===" -ForegroundColor Cyan
  & netlify deploy --prod --dir "." 
}
Write-Host "=== COMPLETATO ===" -ForegroundColor Green
