#Requires -Version 7.2
# Run this helper in a PowerShell window to use a private loopback-only test cluster.
# It never connects to the system PostgreSQL service.
param([switch]$Stop, [switch]$TestAdmin)

function Use-WallitorLocalDatabase {
    $ErrorActionPreference = 'Stop'
    if (!$IsWindows) { throw 'Use a dedicated PostgreSQL DATABASE_URL outside Windows.' }
    $bin = if (Get-Command pg_ctl.exe -ErrorAction SilentlyContinue) {
        Split-Path (Get-Command pg_ctl.exe).Source
    } else { "$env:ProgramFiles/PostgreSQL/18/bin" }
    $root = Join-Path $PSScriptRoot '../.local'
    $data = Join-Path $root 'pgdata'
    $key = Join-Path $root 'dev.credential'
    $portNumber = 55432
    if ($Stop) {
        & "$bin/pg_ctl.exe" -D $data -m fast -w stop
        if ($LASTEXITCODE) { throw 'Could not stop local PostgreSQL' }
        if ($env:DATABASE_URL -like "postgres://*@127.0.0.1:$portNumber/*") {
            Remove-Item Env:DATABASE_URL
        }
        return
    }
    if (!(Test-Path -LiteralPath $data)) {
        New-Item -ItemType Directory -Path $root -Force | Out-Null
        $secret = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24))
        $secret | ConvertTo-SecureString -AsPlainText -Force | ConvertFrom-SecureString |
            Set-Content -LiteralPath $key
        $temp = New-TemporaryFile
        try {
            $secret | Set-Content -LiteralPath $temp.FullName -Encoding ascii
            & "$bin/initdb.exe" -D $data -U postgres -E UTF8 --no-locale -A scram-sha-256 --pwfile=$($temp.FullName)
            if ($LASTEXITCODE) { throw 'Local initdb failed' }
        } finally {
            Remove-Item -LiteralPath $temp.FullName
        }
    }
    $credential = [pscredential]::new('postgres', ((Get-Content -LiteralPath $key) | ConvertTo-SecureString))
    $password = $credential.GetNetworkCredential().Password
    & "$bin/pg_ctl.exe" status -D $data | Out-Null
    if ($LASTEXITCODE -eq 3) {
        & "$bin/pg_ctl.exe" -D $data -l "$root/postgres.log" -o "-h 127.0.0.1 -p $portNumber" -w start
        if ($LASTEXITCODE) { throw 'Local PostgreSQL failed to start. Check .local/postgres.log.' }
    } elseif ($LASTEXITCODE) { throw 'Cannot verify local PostgreSQL status' }
    if ($TestAdmin) {
        # sqlx::test creates its own databases on this disposable cluster.
        $env:DATABASE_URL = "postgres://postgres:$password@127.0.0.1:$portNumber/postgres"
        return
    }
    $appKey = Join-Path $root 'app.credential'
    if (!(Test-Path -LiteralPath $appKey)) {
        $appSecret = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24))
        $previous = $env:PGPASSWORD
        try {
            $env:PGPASSWORD = $password
            @"
CREATE ROLE workshop_dev LOGIN PASSWORD '$appSecret';
CREATE DATABASE workshop OWNER workshop_dev;
"@ | & "$bin/psql.exe" -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -p $portNumber -U postgres -d postgres
            if ($LASTEXITCODE) { throw 'Could not create the workshop development database' }
        } finally {
            $env:PGPASSWORD = $previous
        }
        $appSecret | ConvertTo-SecureString -AsPlainText -Force | ConvertFrom-SecureString |
            Set-Content -LiteralPath $appKey
    }
    $app = [pscredential]::new('workshop_dev', ((Get-Content -LiteralPath $appKey) | ConvertTo-SecureString))
    $env:DATABASE_URL = "postgres://workshop_dev:$($app.GetNetworkCredential().Password)@127.0.0.1:$portNumber/workshop"
    Write-Host "Workshop development database ready on 127.0.0.1:$portNumber"
}

Use-WallitorLocalDatabase
