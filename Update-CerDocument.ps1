param(
  [Parameter(Mandatory=$true)] [string]$CerId,          # es: cer_terracina_ets
  [ValidateSet("create","protocol","pec","conserve")]   # azione
  [Parameter(Mandatory=$true)] [string]$Action,

  # --- CREATE ---
  [string]$PdfPath,                                     # file principale (pdf firmato)
  [string]$Title      = "Contratto Servizi firmato",
  [string]$Type       = "contratto_servizi_firmato",
  [string]$SignedBy   = "",

  # --- PROTOCOL ---
  [string]$ProtocolNumber,
  [string]$ProtocolDateISO,                             # yyyy-MM-dd
  [string]$ProtocolNotes,

  # --- PEC ---
  [string]$PecFrom,
  [string[]]$PecTo,
  [string]$PecSubject,
  [string]$PecDateISO,
  [string]$PecMessageId,
  [string[]]$PecAttachments,                            # percorsi file locali da caricare in /pec

  # --- CONSERVAZIONE ---
  [string]$ConservProvider,
  [string]$ConservBatchId,
  [string]$ConservDateISO,
  [string]$ConservEvidencePath,                         # file locale attestato (pdf)
  
  # --- Target doc (se update) ---
  [string]$DocId                                       # se non indicato, tenta match sull'ultimo del tipo
)

$ErrorActionPreference = "Stop"
function JsonLoad($path){ if(Test-Path $path){ (Get-Content $path -Raw | ConvertFrom-Json) } else { @{ documents = @() } } }
function JsonSave($obj,$path){ $obj | ConvertTo-Json -Depth 9 | Out-File -Encoding UTF8 $path }
function Slug([string]$s){ return ($s -replace '[^\p{L}\p{Nd}]+' ,'_').Trim('_').ToLower() }

$root    = Split-Path -Parent $MyInvocation.MyCommand.Path
$docsDir = Join-Path $root "data\cer\$CerId\docs"
$pecDir  = Join-Path $docsDir "pec"
$consDir = Join-Path $docsDir "conservazione"
$docsJson= Join-Path $docsDir "docs.json"

New-Item -ItemType Directory -Force -Path $docsDir | Out-Null

# Carica JSON
$json = JsonLoad $docsJson
if (-not $json.documents){ $json | Add-Member -Name documents -Value (@()) -MemberType NoteProperty -Force }

# Helper: trova documento target
function Find-Target(){
  param([string]$type,[string]$id)
  if ($id){ return @($json.documents | Where-Object { $_.id -eq $id })[-1] }
  # fallback: ultimo per tipo
  return @($json.documents | Where-Object { $_.type -eq $type } | Sort-Object date_iso | Select-Object -Last 1)
}

switch ($Action) {
  "create" {
    if (!(Test-Path $PdfPath)) { throw "PDF non trovato: $PdfPath" }
    $ts = Get-Date -Format "yyyyMMdd_HHmmss"
    $slug = Slug $Title
    $destFile = "$ts`_$slug.pdf"
    Copy-Item -Force $PdfPath (Join-Path $docsDir $destFile)

    # hash + meta
    $sha = (Get-FileHash -Algorithm SHA256 (Join-Path $docsDir $destFile)).Hash.ToLower()
    $fi  = Get-Item (Join-Path $docsDir $destFile)

    $entry = [ordered]@{
      id         = "${Type}_$ts"
      filename   = $destFile
      title      = $Title
      type       = $Type
      date_iso   = (Get-Date).ToString("yyyy-MM-dd")
      signed_by  = $SignedBy
      url        = "/data/cer/$CerId/docs/$destFile"
      sha256     = $sha
      size_bytes = $fi.Length
      mime       = "application/pdf"
    }

    # evita duplicati per id
    $json.documents = @($json.documents | Where-Object { $_.id -ne $entry.id })
    $json.documents += $entry
    Write-Host "Creato documento: $($entry.id)" -ForegroundColor Green
  }

  "protocol" {
    if (-not $ProtocolNumber){ throw "Manca -ProtocolNumber" }
    $doc = Find-Target -type $Type -id $DocId
    if (-not $doc){ throw "Documento non trovato (type=$Type, id=$DocId)" }
    if (-not $doc.protocol){ $doc | Add-Member -Name protocol -Value (@{}) -MemberType NoteProperty -Force }
    $doc.protocol.number   = $ProtocolNumber
    $doc.protocol.date_iso = $ProtocolDateISO; if (-not $doc.protocol.date_iso) { $doc.protocol.date_iso = (Get-Date).ToString("yyyy-MM-dd") }
    $doc.protocol.notes    = $ProtocolNotes
    Write-Host "Protocollo aggiornato su $($doc.id)" -ForegroundColor Green
  }

  "pec" {
    $doc = Find-Target -type $Type -id $DocId
    if (-not $doc){ throw "Documento non trovato (type=$Type, id=$DocId)" }
    if (-not $doc.pec){ $doc | Add-Member -Name pec -Value (@{}) -MemberType NoteProperty -Force }
    $doc.pec.from       = $PecFrom
    $doc.pec.to         = $PecTo
    $doc.pec.subject    = $PecSubject
    $doc.pec.date_iso = $PecDateISO; if (-not $doc.pec.date_iso) { $doc.pec.date_iso = (Get-Date).ToString("yyyy-MM-dd") }
    $doc.pec.message_id = $PecMessageId
    $doc.pec.status     = "inviata"

    if ($PecAttachments){
      New-Item -ItemType Directory -Force -Path $pecDir | Out-Null
      $urls = @()
      foreach($p in $PecAttachments){
        if (Test-Path $p){
          $name = (Split-Path $p -Leaf)
          Copy-Item -Force $p (Join-Path $pecDir $name)
          $urls += "/data/cer/$CerId/docs/pec/$name"
        }
      }
      $doc.pec.attachments = $urls
      if ($urls.Count -ge 2){ $doc.pec.status = "consegnata" } # euristica: accettazione+consegna
    }
    Write-Host "PEC valorizzata su $($doc.id)" -ForegroundColor Green
  }

  "conserve" {
    $doc = Find-Target -type $Type -id $DocId
    if (-not $doc){ throw "Documento non trovato (type=$Type, id=$DocId)" }
    if (-not $doc.conservation){ $doc | Add-Member -Name conservation -Value (@{}) -MemberType NoteProperty -Force }
    $doc.conservation.provider   = $ConservProvider
    $doc.conservation.batch_id   = $ConservBatchId
    $doc.conservation.date_iso = $ConservDateISO; if (-not $doc.conservation.date_iso) { $doc.conservation.date_iso = (Get-Date).ToString("yyyy-MM-dd") }
    $doc.conservation.status     = "conservata"

    if ($ConservEvidencePath -and (Test-Path $ConservEvidencePath)){
      New-Item -ItemType Directory -Force -Path $consDir | Out-Null
      $name = (Split-Path $ConservEvidencePath -Leaf)
      Copy-Item -Force $ConservEvidencePath (Join-Path $consDir $name)
      $doc.conservation.evidence_url = "/data/cer/$CerId/docs/conservazione/$name"
    }
    Write-Host "Conservazione valorizzata su $($doc.id)" -ForegroundColor Green
  }
}

# Salva e deploy
JsonSave $json $docsJson
Push-Location $root
try {
  netlify deploy --prod --dir "."
} finally {
  Pop-Location
}

