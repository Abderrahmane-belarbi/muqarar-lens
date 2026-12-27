@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
title Muqarar Lens - Windows Firewall
echo Server only. Run as administrator to sync the allowed client addresses.
set "MUQARAR_PREVIEW="
if /i "%~1"=="--preview" set "MUQARAR_PREVIEW=1"
powershell.exe -NoProfile -NonInteractive -Command ^
  "$ErrorActionPreference='Stop';" ^
  "$c = Get-Content -Raw -LiteralPath 'network.local.json' | ConvertFrom-Json;" ^
  "function Read-PrivateAddress($ip) {if ($ip -isnot [string] -or $ip -notmatch '^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)' -or ([ipaddress]::Parse($ip)).IPAddressToString -cne $ip) {throw 'Invalid private IPv4 address'}; return $ip};" ^
  "$server = Read-PrivateAddress $c.server; $port = [int]$c.port;" ^
  "if ($port -lt 1 -or $port -gt 65535 -or $c.port -isnot [int]) {throw 'Invalid port'};" ^
  "if ($c.clients -is [array] -and !$c.PSObject.Properties['client']) {$items=$c.clients}" ^
  "elseif (($c.client -is [string] -or $c.client -is [array]) -and !$c.PSObject.Properties['clients']) {$items=@($c.client)}" ^
  "else {throw 'Use one clients list in network.local.json'};" ^
  "if (!$items.Count) {throw 'Missing clients'}; $seen=@($server); $allowed=@();" ^
  "foreach ($item in $items) {" ^
  "  $enabled=$true; if ($item -is [string]) {$ip=Read-PrivateAddress $item} else {" ^
  "    $ip=Read-PrivateAddress $item.ip; if ($item.PSObject.Properties['enabled']) {$enabled=$item.enabled; if ($enabled -isnot [bool]) {throw 'Invalid enabled flag'}}" ^
  "  }; if ($ip -in $seen) {throw 'Client IP duplicated or equal to server address'}; $seen+=$ip; if ($enabled) {$allowed+=$ip}" ^
  "}; Write-Host 'Server:' $server 'Port:' $port 'Allowed:' ($allowed -join ', ');" ^
  "if ($env:MUQARAR_PREVIEW) {exit 0};" ^
  "$local=@(Get-NetIPAddress -AddressFamily IPv4 | Select-Object -ExpandProperty IPAddress);" ^
  "if ($server -notin $local -or @($allowed | Where-Object {$_ -in $local}).Count) {throw 'Check the server and client addresses'};" ^
  "$prefix='Muqarar-Lens-'+$server+'-'; $names=@($allowed | ForEach-Object {$prefix+$_+'-'+$port});" ^
  "$current=@(Get-NetFirewallRule -Name ($prefix+'*-'+$port) -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq $_.DisplayName -and $_.Name -match ('^'+[regex]::Escape($prefix)+'(\d{1,3}\.){3}\d{1,3}-'+$port+'$') });" ^
  "foreach ($rule in $current) {if ($rule.Name -notin $names) {Disable-NetFirewallRule -Name $rule.Name}};" ^
  "foreach ($ip in $allowed) {" ^
  "  $name=$prefix+$ip+'-'+$port; $params=@{Name=$name; Direction='Inbound'; Protocol='TCP'; Action='Allow'; Enabled='True'; LocalAddress=$server; RemoteAddress=$ip; LocalPort=$port; Profile=@('Domain','Private')};" ^
  "  if ($name -in $current.Name) {Set-NetFirewallRule @params} else {New-NetFirewallRule @params -DisplayName $name | Out-Null}" ^
  "}; Write-Host 'Firewall rules updated.'"
if errorlevel 1 (echo Could not update firewall rules. & if defined MUQARAR_PREVIEW exit /b 1)
if defined MUQARAR_PREVIEW exit /b 0
pause
