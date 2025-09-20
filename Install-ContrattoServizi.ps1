param(
  [Parameter(Mandatory=$false)][string]$SuiteRoot = (Get-Location).Path,
  [Parameter(Mandatory=$false)][string]$AddonZip  = (Join-Path (Get-Location).Path "CERtoUSER_Suite_Addon_ContrattoServizi_v1.zip")
)

function Write-Step($msg){ Write-Host "› $msg" -ForegroundColor Cyan }
function Ensure-Dir($p){ if(!(Test-Path $p)){ New-Item -ItemType Directory -Path $p | Out-Null } }

if(!(Test-Path $SuiteRoot)){ throw "SuiteRoot non trovato: $SuiteRoot" }
if(!(Test-Path $AddonZip)){ throw "AddonZip non trovato: $AddonZip" }

$assetsTarget = Join-Path $SuiteRoot "assets\templates\contratti"
$dataTarget   = Join-Path $SuiteRoot "data\models\contracts"
Ensure-Dir $assetsTarget
Ensure-Dir $dataTarget

$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$backupZip = Join-Path $SuiteRoot "backup-contratto-servizi-$timestamp.zip"
Write-Step "Creo backup del sito in: $backupZip"
Add-Type -AssemblyName 'System.IO.Compression.FileSystem'
[System.IO.Compression.ZipFile]::CreateFromDirectory($SuiteRoot, $backupZip)

$tmp = Join-Path $env:TEMP ("addon-contratto-"+[Guid]::NewGuid().ToString())
Ensure-Dir $tmp
Write-Step "Estraggo addon in $tmp"
Expand-Archive -Path $AddonZip -DestinationPath $tmp -Force

$fromAssets = Join-Path $tmp "assets\templates\contratti"
$fromData   = Join-Path $tmp "data\models\contracts"

foreach($f in Get-ChildItem -Path $fromAssets -File){
  Write-Step "Copio asset: $($f.Name)"
  Copy-Item $f.FullName -Destination (Join-Path $assetsTarget $f.Name) -Force
}

$targetModelsJson = Join-Path $dataTarget "models.json"
$newModelsJson = Join-Path $fromData "models.json"

if(!(Test-Path $targetModelsJson)){
  Write-Step "models.json non esiste: lo creo"
  Copy-Item $newModelsJson $targetModelsJson -Force
}else{
  Write-Step "Eseguo merge non distruttivo di models.json"
  $existing = Get-Content $targetModelsJson -Raw | ConvertFrom-Json
  $incoming = Get-Content $newModelsJson   -Raw | ConvertFrom-Json

  if(-not $existing.models){ $existing | Add-Member -NotePropertyName models -NotePropertyValue @() }
  $idsExisting = @{}
  foreach($m in $existing.models){ $idsExisting[$m.id] = $true }

  foreach($m in $incoming.models){
    if($idsExisting.ContainsKey($m.id)){
      Write-Step "Modello già presente: $($m.id) → aggiorno paths e mapping"
      $t = $existing.models | Where-Object { $_.id -eq $m.id }
      $t.name       = $m.name
      $t.version    = $m.version
      $t.files      = $m.files
      $t.mapping    = $m.mapping
      $t.category   = $m.category
      $t.visibility_roles = $m.visibility_roles
    }else{
      Write-Step "Aggiungo nuovo modello: $($m.id)"
      $existing.models += $m
    }
  }
  $existing.updated_at = (Get-Date -Format "yyyy-MM-dd")
  ($existing | ConvertTo-Json -Depth 10) | Set-Content -Path $targetModelsJson -Encoding UTF8
}

Remove-Item $tmp -Recurse -Force
Write-Host "`n✅ Installazione completata. Ora fai il deploy su Netlify (CLI o drag&drop)." -ForegroundColor Green
