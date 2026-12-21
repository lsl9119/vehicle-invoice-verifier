@echo off
setlocal
chcp 65001 >nul
set "invoice_input=%~f1"
cd /d "%~dp0"
if defined invoice_input (
  node verify.js --retry "%invoice_input%"
) else (
  node verify.js --retry
)
pause
