import { execFileSync } from 'node:child_process';
import { createPrivateKey, X509Certificate } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Windows generates the certificate in memory. Only the current Windows user can
// unprotect the stored key. No certificate is installed in a trust store here.
const identity = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$ip = [IPAddress]::Parse($env:MUQARAR_TLS_IP)
$store = $env:MUQARAR_TLS_HOME
$scope = [System.Security.Cryptography.DataProtectionScope]::CurrentUser
if ($store) {
  $file = Join-Path $store ($ip.ToString() + '.protected')
  if (Test-Path -LiteralPath $file) {
    $sealed = [IO.File]::ReadAllBytes($file)
    $bytes = [Security.Cryptography.ProtectedData]::Unprotect($sealed, $null, $scope)
    [Text.Encoding]::ASCII.GetString($bytes)
    exit 0
  }
}
$rsa = [Security.Cryptography.RSACng]::new(2048)
$request = [Security.Cryptography.X509Certificates.CertificateRequest]::new(
  ('CN=' + $ip), $rsa, [Security.Cryptography.HashAlgorithmName]::SHA256,
  [Security.Cryptography.RSASignaturePadding]::Pkcs1)
$names = [Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
$names.AddIpAddress($ip)
$request.CertificateExtensions.Add($names.Build())
$request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false,$false,0,$true))
$usage = [Security.Cryptography.OidCollection]::new()
[void]$usage.Add([Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.1'))
$request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($usage,$false))
$now = [DateTimeOffset]::UtcNow
$cert = $request.CreateSelfSigned($now.AddMinutes(-5), $now.AddDays(365))
$key = $rsa.Key.Export([Security.Cryptography.CngKeyBlobFormat]::Pkcs8PrivateBlob)
$data = [Convert]::ToBase64String($cert.RawData) + ' ' + [Convert]::ToBase64String($key)
if ($store) {
  [void][IO.Directory]::CreateDirectory($store)
  $bytes = [Text.Encoding]::ASCII.GetBytes($data)
  $sealed = [Security.Cryptography.ProtectedData]::Protect($bytes, $null, $scope)
  [IO.File]::WriteAllBytes($file, $sealed)
}
$data
`;

export function windowsIdentity(ip: string, store: string) {
  const data = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', identity], {
    windowsHide: true,
    encoding: 'ascii',
    env: { ...process.env, MUQARAR_TLS_IP: ip, MUQARAR_TLS_HOME: store },
  });
  const [certificate, privateKey] = data.trim().split(' ');
  const cert = new X509Certificate(Buffer.from(certificate, 'base64'));
  const key = createPrivateKey({ key: Buffer.from(privateKey, 'base64'), type: 'pkcs8', format: 'der' });
  if (!cert.checkIP(ip) || !cert.checkPrivateKey(key) || cert.ca || cert.validToDate <= new Date())
    throw Error('Invalid or expired network certificate. See README.md for renewal.');
  return { cert, key };
}

export function serverIdentity(ip: string, root: string) {
  if (!process.env.LOCALAPPDATA) throw Error('A Windows user profile is required for network mode.');
  const store = join(process.env.LOCALAPPDATA, 'Muqarar Lens', 'Network');
  const identity = windowsIdentity(ip, store);
  writeFileSync(join(root, 'Muqarar Client.cer'), identity.cert.raw);
  return identity;
}
