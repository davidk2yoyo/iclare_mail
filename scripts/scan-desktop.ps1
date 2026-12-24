param([Parameter(Mandatory)][string]$Path)
$ErrorActionPreference = 'Stop'
$target = (Resolve-Path -LiteralPath $Path).Path
$status = Get-MpComputerStatus
if (!$status.AntivirusEnabled -or !$status.AntivirusSignatureVersion -or $status.DefenderSignaturesOutOfDate) {
    throw 'Microsoft Defender is unavailable. Windows publication blocked.'
}
$scanner = Join-Path $env:ProgramFiles 'Windows Defender\MpCmdRun.exe'
Write-Output "Defender $($status.AntivirusSignatureVersion) scanning $target"
# This custom scan ignores file exclusions and reports detections without
# removing files. Any detection or scan error blocks the upload.
& $scanner -Scan -ScanType 3 -File $target -DisableRemediation
if ($LASTEXITCODE -ne 0) {
    throw "Defender detected a threat or could not complete the scan ($LASTEXITCODE)"
}
