[CmdletBinding()]
param([switch]$Offline)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$mobile = Join-Path $repo 'mobile'
$android = Join-Path $mobile 'android'
if (-not (Test-Path -LiteralPath (Join-Path $android 'gradlew.bat'))) {
    throw 'The generated Android project is missing. Use the installed Expo CLI to prebuild Android with --no-install.'
}
$main = Join-Path $android 'app\src\main'
$configDir = Join-Path $main 'res\xml'
New-Item -ItemType Directory -Path $configDir -Force | Out-Null
$networkConfig = Join-Path $mobile 'plugins\smf-network-security.xml'
Copy-Item -LiteralPath $networkConfig -Destination (Join-Path $configDir 'smf_network_security.xml')
$manifestPath = Join-Path $main 'AndroidManifest.xml'
$manifest = New-Object System.Xml.XmlDocument
$manifest.PreserveWhitespace = $true
$manifest.Load($manifestPath)
$ns = 'http://schemas.android.com/apk/res/android'
$app = $manifest.SelectSingleNode('/manifest/application')
if ($app.GetAttribute('networkSecurityConfig', $ns) -ne '@xml/smf_network_security') {
    $attr = $manifest.CreateAttribute('android', 'networkSecurityConfig', $ns)
    $attr.Value = '@xml/smf_network_security'
    [void]$app.Attributes.Append($attr)
    $manifest.Save($manifestPath)
}

Push-Location $android
try {
    $options = @(':app:assembleRelease', '--console=plain', '-PreactNativeArchitectures=arm64-v8a,x86_64')
    if ($Offline) { $options += '--offline' }
    & .\gradlew.bat @options
    if ($LASTEXITCODE -ne 0) { throw "Android release build failed ($LASTEXITCODE)." }
    Get-Item -LiteralPath 'app\build\outputs\apk\release\app-release.apk' |
        Select-Object FullName, Length
} finally { Pop-Location }
