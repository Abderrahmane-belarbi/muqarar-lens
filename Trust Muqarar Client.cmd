@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
title Muqarar Lens - Verify server certificate
echo Client only. Compare the server address and the complete SHA256 fingerprint with the server console.
echo If either differs, close this window. Only proceed with your organization's approval.
powershell.exe -NoProfile -Command ^
  "$ErrorActionPreference='Stop';" ^
  "$path = (Resolve-Path -LiteralPath 'Muqarar Client.cer').Path;" ^
  "$cert = [Security.Cryptography.X509Certificates.X509Certificate2]::new([IO.File]::ReadAllBytes($path));" ^
  "$constraints = $cert.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.19' };" ^
  "if ($cert.HasPrivateKey -or $constraints.CertificateAuthority -ne $false -or $cert.NotAfter -le (Get-Date) -or $cert.Subject -ne $cert.Issuer) { throw 'Unexpected certificate' };" ^
  "$hash = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($cert.RawData)).Replace('-','');" ^
  "Write-Host 'Server:' $cert.Subject; Write-Host 'SHA256:' $hash; Write-Host 'Valid until:' $cert.NotAfter;" ^
  "if ((Read-Host 'Type TRUST to add this certificate to Trusted Roots for your Windows user only') -cne 'TRUST') { Write-Host 'No change.'; exit 0 };" ^
  "$store = [Security.Cryptography.X509Certificates.X509Store]::new('Root','CurrentUser');" ^
  "try { $store.Open('ReadWrite'); $store.Add($cert); Write-Host 'Certificate added. Reopen the browser.' } finally { $store.Close() }"
if errorlevel 1 echo Certificate setup failed. Contact your network administrator.
pause
