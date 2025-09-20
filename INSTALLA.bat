@echo off
title Installer Contratto Servizi CERTOUSER v1
setlocal EnableDelayedExpansion

echo.
echo  ===============================================
echo   Installer Contratto Servizi CERTOUSER v1.0
echo  ===============================================
echo   Questo script installa i template del contratto
echo   nella cartella corrente come SuiteRoot.
echo.

REM Check PowerShell availability
where powershell >nul 2>&1
if errorlevel 1 (
  echo ERRORE: PowerShell non trovato. Uscita.
  pause
  exit /b 1
)

set SCRIPT_PS1=Install-ContrattoServizi.ps1
set ADDON_ZIP=CERtoUSER_Suite_Addon_ContrattoServizi_v1.zip

if not exist "%SCRIPT_PS1%" (
  echo ERRORE: %SCRIPT_PS1% non trovato nella cartella corrente.
  pause
  exit /b 1
)
if not exist "%ADDON_ZIP%" (
  echo ERRORE: %ADDON_ZIP% non trovato nella cartella corrente.
  pause
  exit /b 1
)

echo Cartella SuiteRoot: %cd%
echo Add-on ZIP:        %ADDON_ZIP%
echo.

powershell -ExecutionPolicy Bypass -File "%SCRIPT_PS1%" -SuiteRoot "%cd%" -AddonZip "%cd%\%ADDON_ZIP%"
if errorlevel 1 (
  echo Installazione fallita. Vedi messaggio sopra.
  pause
  exit /b 1
)

echo.
echo OK. Ora fai il deploy del sito su Netlify.
echo - Via CLI:  netlify deploy --prod --dir "%cd%"
echo - Via UI:   zip della cartella e drag&drop su Netlify
echo.
pause
