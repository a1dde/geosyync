[CmdletBinding()]
param(
    [string]$sdk_path = $env:ANDROID_HOME
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if (!$sdk_path) { $sdk_path = $env:ANDROID_SDK_ROOT }
if (!$sdk_path) { $sdk_path = Join-Path $PSScriptRoot '../../../.android_sdk' }
$sdk_path = [IO.Path]::GetFullPath($sdk_path)
$tools_path = Join-Path $sdk_path 'build-tools/35.0.0'
$platform_path = Join-Path $sdk_path 'platforms/android-35/android.jar'
if (!(Test-Path $platform_path) -or !(Test-Path "$tools_path/aapt2.exe")) {
    throw 'Install Android SDK Platform 35 and Build Tools 35.0.0.'
}

$output_path = Join-Path $PSScriptRoot 'build'
$jdk_candidates = @(
    (Join-Path $sdk_path 'jdk/jdk-21.0.13.1+2/bin'),
    (Join-Path $sdk_path 'jdk/*/bin')
)
$jdk_bin = $null
foreach ($candidate in $jdk_candidates) {
    $resolved_candidate = Resolve-Path -LiteralPath $candidate -ErrorAction SilentlyContinue |
        Select-Object -First 1
    if ($resolved_candidate) {
        $jdk_bin = $resolved_candidate.Path
        break
    }
}
if (!$jdk_bin) {
    throw 'Install a JDK in the Android SDK jdk directory.'
}
foreach ($tool_name in @('javac.exe', 'jar.exe', 'keytool.exe')) {
    if (!(Test-Path (Join-Path $jdk_bin $tool_name))) {
        throw "Required JDK tool not found: $tool_name"
    }
}
New-Item -ItemType Directory -Force $output_path | Out-Null
$build_path = Join-Path $output_path ([guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $build_path | Out-Null

Push-Location (Join-Path $PSScriptRoot '..')
try {
    $assets_path = Join-Path $build_path 'assets'
    $resources_path = Join-Path $build_path 'res/drawable-nodpi'
    $classes_path = Join-Path $build_path 'classes'
    $dex_path = Join-Path $build_path 'dex'
    New-Item -ItemType Directory -Force $resources_path, $classes_path, $dex_path | Out-Null
    Copy-Item src/assets/app_icon.png $resources_path -Force
    npm run build -- --mode android --base ./ --outDir $assets_path --emptyOutDir
    & "$tools_path/aapt2.exe" compile --dir "$build_path/res" -o "$build_path/resources.zip"
    & "$tools_path/aapt2.exe" link -I $platform_path --manifest "$PSScriptRoot/AndroidManifest.xml" -o "$build_path/unsigned.apk" "$build_path/resources.zip"
    & (Join-Path $jdk_bin 'javac.exe') --release 8 -classpath $platform_path -d $classes_path "$PSScriptRoot/PreviewActivity.java"
    & (Join-Path $jdk_bin 'jar.exe') cf "$build_path/classes.jar" -C $classes_path .
    & "$tools_path/d8.bat" --lib $platform_path --min-api 26 --output $dex_path "$build_path/classes.jar"
    # The JDK archiver writes ZIP entries with forward slashes on Windows.
    & (Join-Path $jdk_bin 'jar.exe') uf "$build_path/unsigned.apk" -C $dex_path classes.dex -C $build_path assets
    & "$tools_path/zipalign.exe" -f -p 4 "$build_path/unsigned.apk" "$build_path/aligned.apk"
    $key_path = Join-Path $output_path 'preview.keystore'
    if (!(Test-Path $key_path)) {
        & (Join-Path $jdk_bin 'keytool.exe') -genkeypair -keystore $key_path -storepass android -keypass android -alias preview -keyalg RSA -keysize 2048 -validity 10000 -dname 'CN=GEOSYNC Preview'
    }
    $apk_path = Join-Path $build_path 'geosync.apk'
    & "$tools_path/apksigner.bat" sign --v4-signing-enabled false --ks $key_path --ks-pass pass:android --out $apk_path "$build_path/aligned.apk"
    & "$tools_path/apksigner.bat" verify --verbose $apk_path
    $output_apk_path = Join-Path $output_path (Split-Path -Leaf $apk_path)
    Move-Item -LiteralPath $apk_path -Destination $output_apk_path -Force
    Write-Output $output_apk_path
} finally {
    Pop-Location
    $resolved_build_path = (Resolve-Path -LiteralPath $build_path).Path
    if ((Split-Path -Parent $resolved_build_path) -eq $output_path) {
        Remove-Item -LiteralPath $resolved_build_path -Recurse -Force
    }
}
