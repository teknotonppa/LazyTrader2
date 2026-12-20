# LazyTrader 2: julkaisee uuden version kavereille. GitHub-julkaisu, jonka asennetut ohjelmat
# löytävät itse (Options → About → Check for updates, tai kerran päivässä) ja asentavat.
#
# Ennen ajoa:
#   1. Nosta "version" tiedostossa tauri.local.json (esim. 1.0.0 → 1.0.1).
#   2. Kirjoita muutokset suomeksi tiedostoon JULKAISU.md (näkyy päivitysilmoituksessa).
#   3. Commitoi kaikki ja sulje LazyTrader 2 (ilmaisinalueen kuvake → Quit).
#
# Allekirjoitusavain: %USERPROFILE%\.tauri\lazytrader2-updater.key (ei repossa; varmuuskopio
# toisella levyllä). Ilman sitä asennetut ohjelmat eivät voi enää päivittyä.
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

$repo = 'teknotonppa/LazyTrader2'
$key = Join-Path $env:USERPROFILE '.tauri\lazytrader2-updater.key'
if (-not (Test-Path $key)) { throw "Allekirjoitusavainta ei löydy: $key" }
$version = (Get-Content 'tauri.local.json' -Raw | ConvertFrom-Json).version
$tag = "v$version"

function Invoke-Checked {
    param([Parameter(Mandatory)][string]$Command, [string[]]$Arguments = @())
    $global:LASTEXITCODE = 0
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Command $($Arguments -join ' ') epäonnistui (koodi $LASTEXITCODE)" }
}

# Tarkistukset ennen mitään muutosta GitHubiin.
if (git status --porcelain) { throw 'Commitoimattomia muutoksia: commitoi ensin (julkaistun koodin pitää olla repossa).' }
if ((git branch --show-current) -ne 'paikallinen') { throw 'Julkaise haarasta paikallinen.' }
if (Get-Process lazytrader2 -ErrorAction SilentlyContinue) { throw 'LazyTrader 2 on käynnissä: sulje se ilmaisinalueelta (Quit).' }
$global:LASTEXITCODE = 0
gh release view $tag --repo $repo *> $null
if ($LASTEXITCODE -eq 0) { throw "Versio $tag on jo julkaistu: nosta versio tiedostossa tauri.local.json." }
if (-not (Get-Content 'JULKAISU.md' -Raw -Encoding UTF8).Trim()) { throw 'JULKAISU.md on tyhjä.' }

# Pelin data ajan tasalla? Ei estä julkaisua, pelkkä varoitus.
try {
    $repoe = ([string](Invoke-RestMethod 'https://repoe-fork.github.io/poe2/version.txt' -TimeoutSec 15)).Trim()
    $local = (Get-Content 'src/data/mod-data.json' -Raw -Encoding UTF8 | ConvertFrom-Json).version
    if ($repoe -ne $local) { Write-Warning "Pelin data on vanha (RePoE $repoe, sovelluksessa $local): aja ensin scripts\julkaise-data.ps1." }
} catch {
    Write-Warning "RePoE-versiota ei saatu tarkistettua: $($_.Exception.Message)"
}

Invoke-Checked npm @('test')
Invoke-Checked cargo @('test', '--manifest-path', 'src-tauri/Cargo.toml')

$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content $key -Raw
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ''
Invoke-Checked npx @('tauri', 'build', '--config', 'tauri.local.json', '--config', 'tauri.release.json')

$dir = 'src-tauri\target\release\bundle\nsis'
$setup = Get-Item (Join-Path $dir "LazyTrader 2_${version}_x64-setup.exe")
# GitHub muuttaa välilyönnin pisteeksi: ladattava nimi ilman välilyöntiä.
$name = "LazyTrader2_${version}_x64-setup.exe"
Copy-Item $setup.FullName (Join-Path $dir $name) -Force
# [string]: Get-Content lisää piilo-ominaisuuksia, jotka ConvertTo-Json kirjoittaisi.
$sig = [string](Get-Content "$($setup.FullName).sig" -Raw)
$notes = [string](Get-Content 'JULKAISU.md' -Raw -Encoding UTF8)
$json = @{
    version = $version
    notes = $notes.Trim()
    # Kieliasetuksista riippumatta: suomalaisella asetuksella ':' muuttuisi pisteeksi (12.37.52),
    # jota päivittäjä ei hyväksy ("invalid value for pub_date").
    pub_date = (Get-Date).ToUniversalTime().ToString("yyyy-MM-dd'T'HH':'mm':'ss'Z'", [Globalization.CultureInfo]::InvariantCulture)
    platforms = @{ 'windows-x86_64' = @{ signature = $sig.Trim(); url = "https://github.com/$repo/releases/download/$tag/$name" } }
} | ConvertTo-Json -Depth 5
# UTF-8 ilman BOM:ia: päivittäjän JSON-lukija ei hyväksy BOM:ia.
[IO.File]::WriteAllText((Join-Path (Resolve-Path $dir) 'latest.json'), $json, (New-Object Text.UTF8Encoding $false))

# Koodi ensin GitHubiin (GPL: julkaistun ohjelman lähdekoodi saatavilla), sitten julkaisu.
Invoke-Checked git @('push', 'github', 'paikallinen:main')
Invoke-Checked gh @('release', 'create', $tag, (Join-Path $dir $name), (Join-Path $dir 'latest.json'), '--repo', $repo, '--target', 'main', '--title', "LazyTrader 2 $version", '--notes-file', 'JULKAISU.md')
git push varmuus --all

Write-Host "Julkaistu: LazyTrader 2 $version – https://github.com/$repo/releases/tag/$tag" -ForegroundColor Green
Write-Host "Asenna itsellesi: Start-Process '$($setup.FullName)' -ArgumentList /S -Wait" -ForegroundColor Green
