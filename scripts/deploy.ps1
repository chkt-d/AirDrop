#requires -Version 7.4
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9_][a-zA-Z0-9_.-]*@[a-zA-Z0-9][a-zA-Z0-9.-]*$')][string]$Target,
    [Parameter(Mandatory)][string]$IdentityFile,
    [Parameter(Mandatory)][ValidatePattern('^https://[a-zA-Z0-9.-]+$')][string]$PublicUrl
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Push-Location (Join-Path $PSScriptRoot '..')
try {
    $commit = git rev-parse HEAD
    $main = git ls-remote --exit-code origin refs/heads/main
    if (($main -split '\s+')[0] -ne $commit) { throw 'HEAD differs from origin/main' }
    $id = $commit.Substring(0, 10) + '-' + [guid]::NewGuid().ToString('N').Substring(0, 8)
    $sshOptions = @('-o','BatchMode=yes','-o','IdentitiesOnly=yes','-o','StrictHostKeyChecking=yes',
        '-o','ConnectTimeout=10','-i',(Resolve-Path -LiteralPath $IdentityFile).Path)
    $current = ssh @sshOptions $Target 'systemctl --user is-active --quiet bunker.service && sha256sum ~/.local/lib/bunker/wwwroot/index.html'
    $before = ($current -split '\s+')[0]
    if ($before -notmatch '^[a-f0-9]{64}$') { throw 'Cannot identify current release' }

    # Publish only the pushed tree. Never package the developer's data or working directory.
    $work = Join-Path $PWD ".artifacts/peredai-deploy-$id"
    $source = Join-Path $work 'source'
    $publish = Join-Path $work 'publish'
    $upload = Join-Path $work 'upload'
    New-Item -ItemType Directory -Path $source,$upload | Out-Null
    git archive --format=tar "--output=$work/source.tar" $commit FileTransfer scripts/activate-release.sh
    tar -xf "$work/source.tar" -C $source
    dotnet publish "$source/FileTransfer/FileTransfer.csproj" -c Release -r linux-x64 --self-contained true -o $publish --nologo
    foreach ($excluded in 'data','uploads','ClientApp') {
        if (Test-Path -LiteralPath "$publish/$excluded") { throw "Unexpected directory $excluded" }
    }
    $index = "$publish/wwwroot/index.html"
    $expected = (Get-FileHash -LiteralPath $index).Hash
    $archive = 'peredai-linux-x64.tar.gz'
    tar -czf "$upload/$archive" -C $publish .
    $hash = (Get-FileHash -LiteralPath "$upload/$archive").Hash.ToLowerInvariant()
    [IO.File]::WriteAllText("$upload/peredai-linux-x64.sha256", "$hash  $archive" + [char]10)
    Copy-Item -LiteralPath "$source/scripts/activate-release.sh" -Destination $upload

    $remoteDir = ".local/state/peredai/releases/$id"
    ssh @sshOptions $Target "umask 077 && mkdir -p .local/state/peredai/releases && mkdir $remoteDir"
    scp @sshOptions "$upload/$archive" "$upload/peredai-linux-x64.sha256" "$upload/activate-release.sh" "${Target}:$remoteDir/"
    ssh @sshOptions $Target "cd $remoteDir && bash activate-release.sh $before"

    # Check Funnel from the laptop. Never send credentials or register a production device.
    curl.exe --fail --silent --show-error --retry 2 --max-time 25 -H 'Cache-Control: no-cache' "$PublicUrl/" -o "$work/public.html"
    if ((Get-FileHash -LiteralPath "$work/public.html").Hash -ne $expected) {
        throw 'Public HTML differs. Inspect Funnel and the active service before retrying.'
    }
    Write-Output "Verified $commit at $PublicUrl"
} finally {
    Pop-Location
}
