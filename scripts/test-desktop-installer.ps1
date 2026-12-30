# Run only on a disposable, clean GitHub Actions Windows runner.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'Installer test requires a GitHub-hosted runner.'
}
$builds = @(Get-ChildItem 'src-tauri/target/release/bundle/nsis/*-setup.exe')
if ($builds.Count -ne 1) { throw 'Expected one Windows setup executable' }
$config = Get-Content -LiteralPath 'src-tauri/tauri.conf.json' -Raw | ConvertFrom-Json
$expected = "$($config.productName)_$($config.version)_x64-setup.exe"
if ($builds[0].Name -ne $expected) { throw "Expected current setup $expected" }
New-Item -ItemType Directory -Path windows-installer | Out-Null
$setup = Join-Path $PWD 'windows-installer\iClare-Mail-Setup.exe'
Copy-Item -LiteralPath $builds[0].FullName -Destination $setup
./scripts/scan-desktop.ps1 -Path $setup
Get-FileHash -LiteralPath $setup -Algorithm SHA256 | Format-List

$dir = Join-Path $env:RUNNER_TEMP 'iClare Mail'
if (Test-Path -LiteralPath $dir) { throw 'Test folder is already in use' }
$install = Start-Process $setup -ArgumentList "/S /D=$dir" -PassThru -Wait -WindowStyle Hidden
if ($install.ExitCode -ne 0) { throw "Setup failed: $($install.ExitCode)" }
$exe = Join-Path $dir 'iclare-mail.exe'
$runtime = Join-Path $dir 'runtime'
$uninstall = Join-Path $dir 'uninstall.exe'
$stage = (Resolve-Path desktop-out).Path
foreach ($file in Get-ChildItem desktop-out -File -Recurse) {
    $relative = $file.FullName.Substring($stage.Length + 1)
    $installed = Join-Path $dir $relative
    if ((Get-FileHash -LiteralPath $installed).Hash -eq (Get-FileHash -LiteralPath $file.FullName).Hash) {
        continue
    }
    if ($relative -ne 'iclare-mail.exe') {
        throw "Installed file mismatch: $relative"
    }
    # Tauri sets a fixed NSIS marker while bundling and restores the build
    # binary afterwards. Accept only that exact byte substitution.
    node scripts/check-desktop-marker.mjs $file.FullName $installed
    if ($LASTEXITCODE -ne 0) { throw 'Unexpected changes in installed executable' }
}
./scripts/scan-desktop.ps1 -Path $dir
node scripts/check-desktop.mjs $runtime
if ($LASTEXITCODE -ne 0) { throw 'Installed backend failed' }

# A normal user has no system Node, npm or development tools on PATH.
$env:Path = "$env:SystemRoot\System32;$env:SystemRoot"
# MainWindowHandle only reports a visible top-level window. Launch the UI
# normally, just as a user would, even on the hosted runner.
$app = Start-Process $exe -WorkingDirectory $dir -PassThru
try {
    $ready = $false
    $timer = [System.Diagnostics.Stopwatch]::StartNew()
    $pageReady = $false
    $connected = $false
    $windowReady = $false
    $previous = ''
    while ($timer.Elapsed.TotalSeconds -lt 90) {
        $app.Refresh()
        $windowReady = $app.MainWindowHandle -ne 0
        if ($app.HasExited) { throw "Native app exited: $($app.ExitCode)" }
        try {
            $response = Invoke-WebRequest -UseBasicParsing -Uri http://127.0.0.1:4198/ -TimeoutSec 2
            $status = Invoke-RestMethod -Uri http://127.0.0.1:4198/desktop-ready -TimeoutSec 2
            $pageReady = $response.Content -match 'iClare'
            $connected = $status.connected -eq $true
            if ($pageReady -and $windowReady -and $connected) {
                $ready = $true
                break
            }
        } catch [System.Net.WebException] {
            $pageReady = $false
            $connected = $false
        }
        $stage = "window=$windowReady page=$pageReady mail=$connected"
        if ($stage -ne $previous) {
            Write-Output "Desktop startup $stage"
            $previous = $stage
        }
        Start-Sleep -Milliseconds 500
    }
    if (!$ready) { throw "Desktop startup timed out after 90 seconds ($previous)" }
    if (!$status.vault) { throw 'Windows protected session storage unavailable' }
    if (!$app.CloseMainWindow() -or !$app.WaitForExit(15000)) { throw 'Desktop shutdown failed' }
} finally {
    if (!$app.HasExited) { $app.Kill() }
}
$remove = Start-Process $uninstall -ArgumentList '/S' -WindowStyle Hidden -Wait -PassThru
if ($remove.ExitCode -ne 0 -or (Test-Path $exe) -or (Test-Path "$runtime\node.exe")) {
    throw 'Uninstall did not remove the desktop application'
}
Write-Output 'Verified setup, installed files, native window, local service, shutdown and uninstall.'
