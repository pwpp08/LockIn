# Builds a new LockIn APK and publishes it as a GitHub release, which the app's
# updater (Beállítások → Frissítés) picks up.
#
#   .\scripts\release.ps1 1.2.0 "Mi változott"
#
# Needs: the GitHub CLI (gh) logged in, the Android SDK at C:\Android\Sdk.
param(
  [Parameter(Mandatory = $true)][string]$Version,
  [string]$Notes = ""
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

# 1. Version: app.json's version and a versionCode one higher than before.
$app = Get-Content app.json -Raw | ConvertFrom-Json
$app.expo.version = $Version
$app.expo.android.versionCode = [int]$app.expo.android.versionCode + 1
$app | ConvertTo-Json -Depth 20 | Set-Content app.json -Encoding utf8
Write-Host "Version $Version (code $($app.expo.android.versionCode))"

# 2. Native project picks the version up (keeps the signing key in android/app).
npx expo prebuild --platform android --no-install
if ($LASTEXITCODE -ne 0) { throw 'prebuild failed' }

# 3. Release APK.
$env:ANDROID_HOME = 'C:\Android\Sdk'
$env:GRADLE_USER_HOME = 'C:\dev\.gradle'
$env:NODE_ENV = 'production'
Push-Location android
.\gradlew.bat assembleRelease -PreactNativeArchitectures=arm64-v8a --no-daemon --console=plain
$ok = $LASTEXITCODE
Pop-Location
if ($ok -ne 0) { throw 'Gradle build failed' }
New-Item -ItemType Directory -Force dist | Out-Null
Copy-Item android\app\build\outputs\apk\release\app-release.apk dist\lockin.apk -Force

# 4. Commit, tag and publish.
git add -A
git commit -m "Release $Version"
git push
gh release create "v$Version" dist\lockin.apk --title "LockIn $Version" --notes $(if ($Notes) { $Notes } else { "LockIn $Version" })
Write-Host "Published v$Version"
