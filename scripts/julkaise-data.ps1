# LazyTrader 2: julkaisee pelin datan (src/data/mod-data.json) asennetuille ohjelmille ilman uutta
# versiota. Asennetut ohjelmat lataavat tiedoston kerran vuorokaudessa GitHubin haarasta `data`
# (https://raw.githubusercontent.com/teknotonppa/LazyTrader2/data/mod-data.json); haarassa on vain
# tämä yksi tiedosto, joten julkaisematon koodi ei tule julkiseksi.
#
# Aja, kun pääikkunan admin-ilmoitus kertoo pelin datan olevan vanhentunut, tai liigan/patchin jälkeen.
#
# Vaiheet: `npm run data` (RePoE → mod-data.json), `npm test`, datan commit haaraan `paikallinen`,
# pelkän datatiedoston commit väliaikaisella indeksillä (työhakemisto ja oikea indeksi eivät muutu),
# push GitHubin haaraan `data` ja varmuuskopio (`varmuus`).
#
# Jos GitHubin data on jo RePoE:n uusinta peliversiota, mitään ei tehdä (ei turhaa 2 Mt:n latausta
# kaikille). -Pakota julkaisee silti (esim. liigan alussa, kun kauppasivun statit muuttuivat).
#
# -KuivaAjo: ei käännä, ei testaa, ei committaa haaraan `paikallinen` eikä pushaa; näyttää, mitä
# julkaistaisiin. (Git-objektit kirjoitetaan silti repoon: viittaamattomia, harmittomia.)
param([switch]$KuivaAjo, [switch]$Pakota)
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

$dataFile = 'src/data/mod-data.json'

function Invoke-Checked {
    param([Parameter(Mandatory)][string]$Command, [string[]]$Arguments = @())
    $global:LASTEXITCODE = 0
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Command $($Arguments -join ' ') epäonnistui (koodi $LASTEXITCODE)" }
}

# Tarkistukset ennen mitään muutosta.
if ((git branch --show-current) -ne 'paikallinen') { throw 'Julkaise haarasta paikallinen.' }
$dirty = git status --porcelain
if ($dirty) { throw "Commitoimattomia muutoksia: $($dirty -join '; ')" }

# Ajaa gitin niin, että sen stderr ja virhekoodi eivät keskeytä skriptiä (Windows PowerShell 5.1
# muuttaisi stderr-tulosteen päättäväksi virheeksi); palauttaa tulosteen, koodi $LASTEXITCODE:ssa.
function Invoke-GitQuiet {
    param([string[]]$Arguments)
    $ErrorActionPreference = 'Continue'
    $global:LASTEXITCODE = 0
    $out = & git @Arguments 2> $null
    $out
}

# GitHubin data-haara vertailua varten. Ensimmäisellä kerralla haaraa ei ole: virhe ohitetaan.
Invoke-GitQuiet @('fetch', 'github', '+refs/heads/data:refs/remotes/github/data') | Out-Null
if ($LASTEXITCODE -ne 0) { Write-Host 'GitHubin data-haaraa ei saatu haettua (ensimmäisellä kerralla sitä ei vielä ole).' }
$parent = Invoke-GitQuiet @('rev-parse', '--verify', '--quiet', 'refs/remotes/github/data')
if ($LASTEXITCODE -ne 0) { $parent = $null }
$published = $null
if ($parent) {
    $json = Invoke-GitQuiet @('show', 'refs/remotes/github/data:mod-data.json')
    if ($LASTEXITCODE -eq 0) { $published = (($json -join '') | ConvertFrom-Json).version }
}

# Sama peliversio jo julkaistu: ei rakenneta eikä julkaista turhaan (-Pakota ohittaa).
if (-not $KuivaAjo -and -not $Pakota -and $published) {
    try {
        $repoe = ([string](Invoke-RestMethod 'https://repoe-fork.github.io/poe2/version.txt' -TimeoutSec 15)).Trim()
    } catch {
        $repoe = $null
        Write-Warning "RePoE-versiota ei saatu tarkistettua: $($_.Exception.Message). Rakennetaan silti."
    }
    if ($repoe -and $repoe -eq $published) {
        Write-Host "GitHubin data on jo peliversiota $published (RePoE $repoe): ei julkaistavaa. -Pakota julkaisee silti." -ForegroundColor Green
        return
    }
}

if (-not $KuivaAjo) {
    try {
        Invoke-Checked npm @('run', 'data')
        Invoke-Checked npm @('test')
    } catch {
        # Ei jätetä keskeneräistä dataa: muuten seuraava ajo pysähtyisi "commitoimattomiin muutoksiin".
        git checkout -- $dataFile
        throw
    }
}
$version = (Get-Content $dataFile -Raw -Encoding UTF8 | ConvertFrom-Json).version
# "unknown" (RePoE:n version.txt ei latautunut) ei saa päätyä kaikkien asennuksiin.
if ($version -notmatch '^\d+(\.\d+)+$') {
    if (-not $KuivaAjo) { git checkout -- $dataFile }
    throw "Datan peliversio '$version' ei ole versionumero: RePoE:n version.txt ei ehkä latautunut. Yritä uudelleen."
}

if (-not $KuivaAjo) {
    if (git status --porcelain $dataFile) {
        Invoke-Checked git @('add', $dataFile)
        Invoke-Checked git @('commit', '-m', "Update mod data (PoE2 $version)")
        Write-Host "Data commitoitu haaraan paikallinen (PoE2 $version)."
    } else {
        Write-Host "Data ei muuttunut haaraan paikallinen nähden (PoE2 $version)."
    }
}

# Commit, jossa on vain datatiedosto: väliaikainen indeksi, joten työhakemisto ja oikea indeksi
# eivät muutu. hash-object -w ja commit-tree kirjoittavat objektit repoon myös kuivaajossa
# (viittaamattomia, harmittomia; git poistaa ne aikanaan itse).
$global:LASTEXITCODE = 0
$blob = git hash-object -w $dataFile
if ($LASTEXITCODE -ne 0 -or -not $blob) { throw "git hash-object epäonnistui (koodi $LASTEXITCODE)" }
$index = Join-Path ([IO.Path]::GetTempPath()) 'lazytrader-data-index'
$oldIndex = $env:GIT_INDEX_FILE
$env:GIT_INDEX_FILE = $index
try {
    if (Test-Path $index) { Remove-Item $index }
    $global:LASTEXITCODE = 0
    git update-index --add --cacheinfo "100644,$blob,mod-data.json"
    if ($LASTEXITCODE -ne 0) { throw "git update-index epäonnistui (koodi $LASTEXITCODE)" }
    $tree = git write-tree
    if ($LASTEXITCODE -ne 0 -or -not $tree) { throw "git write-tree epäonnistui (koodi $LASTEXITCODE)" }
} finally {
    if ($oldIndex) { $env:GIT_INDEX_FILE = $oldIndex } else { Remove-Item Env:GIT_INDEX_FILE }
    Remove-Item $index -ErrorAction SilentlyContinue
}

if ($parent) {
    $parentTree = git rev-parse "$parent^{tree}"
    if ($LASTEXITCODE -ne 0) { throw "git rev-parse epäonnistui (koodi $LASTEXITCODE)" }
    if ($parentTree -eq $tree) {
        Write-Host "GitHubin data on jo ajan tasalla ($version)." -ForegroundColor Green
        return
    }
}

$commitArgs = @('commit-tree', $tree, '-m', "Mod data: PoE2 $version")
if ($parent) { $commitArgs += @('-p', $parent) }
$global:LASTEXITCODE = 0
$commit = git @commitArgs
if ($LASTEXITCODE -ne 0 -or -not $commit) { throw "git commit-tree epäonnistui (koodi $LASTEXITCODE)" }

if ($KuivaAjo) {
    Write-Host "Kuivaajo (PoE2 $version): mitään ei pushattu."
    Write-Host "  tree:   $tree"
    Write-Host "  commit: $commit"
    Write-Host "  push:   git push github ${commit}:refs/heads/data"
    return
}

Invoke-Checked git @('push', 'github', "${commit}:refs/heads/data")
Write-Host "Data julkaistu (PoE2 $version): asennetut ohjelmat hakevat sen vuorokauden sisällä." -ForegroundColor Green

# Varmuuskopio: haarat ja data-haaran commit (se ei ole minkään paikallisen haaran päässä).
try {
    Invoke-Checked git @('push', 'varmuus', '--all')
    Invoke-Checked git @('push', 'varmuus', "${commit}:refs/heads/data")
} catch {
    Write-Warning "Julkaisu GitHubiin onnistui, mutta varmuuskopio epäonnistui: $($_.Exception.Message)"
}
