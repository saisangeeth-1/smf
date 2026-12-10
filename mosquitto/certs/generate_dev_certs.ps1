# Generate local development CA and Mosquitto server TLS certificates (outside Git).
# Run from the repository root (D:\SMF) in Windows PowerShell 5.1:
#   .\mosquitto\certs\generate_dev_certs.ps1

$ErrorActionPreference = "Stop"
$CertsDir = Split-Path -Parent $MyInvocation.MyCommand.Path

$ExtFile = Join-Path $CertsDir "server_ext.cnf"
@"
subjectAltName = DNS:mosquitto,DNS:localhost,IP:127.0.0.1
extendedKeyUsage = serverAuth
"@ | Set-Content -Path $ExtFile -Encoding ASCII

$ShellScript = @'
set -e
if ! command -v openssl >/dev/null 2>&1; then
    apk add --no-cache openssl >/dev/null
fi
openssl genrsa -out /certs/ca.key 2048
openssl req -x509 -new -nodes -key /certs/ca.key -sha256 -days 365 -subj "/CN=SJIT-Fleet-Dev-CA" -out /certs/ca.crt
openssl genrsa -out /certs/server.key 2048
openssl req -new -key /certs/server.key -subj "/CN=mosquitto" -out /certs/server.csr
openssl x509 -req -in /certs/server.csr -CA /certs/ca.crt -CAkey /certs/ca.key -CAcreateserial -out /certs/server.crt -days 365 -sha256 -extfile /certs/server_ext.cnf
rm -f /certs/server.csr
chmod 644 /certs/ca.crt /certs/server.crt /certs/server.key
'@ -replace "`r", ""

docker run --rm --entrypoint sh -v "${CertsDir}:/certs" eclipse-mosquitto:2.0.20 -c $ShellScript
if ($LASTEXITCODE -ne 0) {
    throw "OpenSSL certificate generation failed."
}

Write-Host "Generated local dev TLS certificates in $CertsDir"
