# Generate local development HTTPS/WSS CA and Nginx server certificates (outside Git).
# Run from the repository root (D:\SMF) in Windows PowerShell 5.1:
#   .\nginx\certs\generate_dev_https_certs.ps1

$ErrorActionPreference = "Stop"
$CertsDir = Split-Path -Parent $MyInvocation.MyCommand.Path

$CaExtFile = Join-Path $CertsDir "ca_ext.cnf"
@"
[req]
distinguished_name = req_distinguished_name
x509_extensions = v3_ca
prompt = no

[req_distinguished_name]
CN = SJIT-Fleet-HTTPS-Dev-CA

[v3_ca]
basicConstraints = critical, CA:true
keyUsage = critical, keyCertSign, cRLSign
subjectKeyIdentifier = hash
"@ | Set-Content -Path $CaExtFile -Encoding ASCII

$ExtFile = Join-Path $CertsDir "https_ext.cnf"
@"
basicConstraints = CA:false
keyUsage = digitalSignature, keyEncipherment
subjectAltName = DNS:localhost,IP:127.0.0.1
extendedKeyUsage = serverAuth
"@ | Set-Content -Path $ExtFile -Encoding ASCII

$ShellScript = @'
set -e
if ! command -v openssl >/dev/null 2>&1; then
    apk add --no-cache openssl >/dev/null
fi
openssl genrsa -out /certs/ca.key 2048
openssl req -x509 -new -nodes -key /certs/ca.key -sha256 -days 365 -config /certs/ca_ext.cnf -out /certs/ca.crt
openssl genrsa -out /certs/server.key 2048
openssl req -new -key /certs/server.key -subj "/CN=localhost" -out /certs/server.csr
openssl x509 -req -in /certs/server.csr -CA /certs/ca.crt -CAkey /certs/ca.key -CAcreateserial -out /certs/server.crt -days 365 -sha256 -extfile /certs/https_ext.cnf
rm -f /certs/server.csr
chmod 644 /certs/ca.crt /certs/server.crt /certs/server.key
'@ -replace "`r", ""

docker run --rm --entrypoint sh -v "${CertsDir}:/certs" eclipse-mosquitto:2.0.20 -c $ShellScript
if ($LASTEXITCODE -ne 0) {
    throw "OpenSSL HTTPS certificate generation failed."
}

Write-Host "Generated local HTTPS/WSS certificates in $CertsDir"
