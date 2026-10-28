<#
.SYNOPSIS
    Script de auditoria de integridade para a documentacao tecnica e especificacoes do StudyApp.
.DESCRIPTION
    Verifica automaticamente nos 27 arquivos de especificacao em docs/StudyApp/:
    1. Resolucao e existencia de arquivos-alvo de todos os Obsidian wikilinks [[...]];
    2. Ausencia de pipes desescapados (|) dentro de links Obsidian em tabelas Markdown;
    3. Contagem esperada de 40 decisoes formais (D, DS, DD, DM, DA, DL, DY);
    4. Contagem esperada de 62 casos de uso (UC-01 a UC-62);
    5. Presenca e contagem dos 91 invariantes de dominio (K, Q, S, A, P, M, AI, L, Y);
    6. Contagem e definicao das 17 tabelas SQLite (14 primarias + 3 derivadas).
.OUTPUTS
    Exit Code 0: Todos os testes passaram sem erros.
    Exit Code 1: Falha de integridade em uma ou mais verificacoes.
#>

[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'

# 1. Localizacao do Repositorio e Diretorio docs/StudyApp
$ScriptDir = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$RepoRoot = $null
$candidate = $ScriptDir

while ($candidate -and (Test-Path $candidate -ErrorAction SilentlyContinue)) {
    if (Test-Path (Join-Path $candidate "docs/StudyApp")) {
        $RepoRoot = (Resolve-Path $candidate).Path
        break
    }
    $parent = Split-Path -Parent $candidate
    if ($parent -eq $candidate) { break }
    $candidate = $parent
}

if (-not $RepoRoot) {
    if (Test-Path "docs/StudyApp") {
        $RepoRoot = (Resolve-Path ".").Path
    } else {
        Write-Error "ERRO FATAL: Diretorio 'docs/StudyApp' nao foi localizado a partir de '$ScriptDir'."
        exit 1
    }
}

$DocsPath = Join-Path $RepoRoot "docs/StudyApp"
Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "   StudyApp Docs Auditor - Verificacao de Integridade da Spec    " -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "Repositorio: $RepoRoot" -ForegroundColor DarkGray
Write-Host "Documentacao: $DocsPath`n" -ForegroundColor DarkGray

$errorsFound = 0
$docFiles = Get-ChildItem -Recurse $DocsPath -Filter *.md

if ($docFiles.Count -ne 27) {
    Write-Host "[!] ALERTA: Esperados 27 arquivos em docs/StudyApp, encontrados $($docFiles.Count)." -ForegroundColor Yellow
} else {
    Write-Host "[OK] 27 arquivos de especificacao localizados com sucesso." -ForegroundColor Green
}

# Mapa de nomes de arquivos para resolucao de wikilinks (case-insensitive)
$fileMap = @{}
foreach ($f in $docFiles) {
    $baseName = [System.IO.Path]::GetFileNameWithoutExtension($f.Name).ToLower()
    $fileMap[$baseName] = $f.FullName
    $fileMap[$f.Name.ToLower()] = $f.FullName
}

# -----------------------------------------------------------------
# Verificacao 1: Wikilinks quebrados
# -----------------------------------------------------------------
Write-Host "`n[1/6] Verificando integridade de Obsidian Wikilinks [[...]]..." -ForegroundColor White
$brokenLinks = @()
$totalLinks = 0

foreach ($f in $docFiles) {
    $lines = Get-Content $f.FullName -Encoding UTF8
    for ($i = 0; $i -lt $lines.Count; $i++) {
        $line = $lines[$i]
        $regexMatches = [regex]::Matches($line, '\[\[([^\]]+)\]\]')
        foreach ($m in $regexMatches) {
            $totalLinks++
            $raw = $m.Groups[1].Value
            # Separar label por \| ou |
            $target = ($raw -split '\\\||(?<!\\)\|')[0].Trim()
            # Separar ancora (#)
            $targetFile = ($target -split '#')[0].Trim()

            if ([string]::IsNullOrWhiteSpace($targetFile)) {
                # Link de ancora no proprio arquivo
                continue
            }

            $cleanName = if ($targetFile.ToLower().EndsWith(".md")) {
                $targetFile.Substring(0, $targetFile.Length - 3).ToLower()
            } else {
                $targetFile.ToLower()
            }

            if (-not $fileMap.ContainsKey($cleanName) -and -not $fileMap.ContainsKey($targetFile.ToLower())) {
                $brokenLinks += [PSCustomObject]@{
                    File = $f.FullName.Replace($RepoRoot, "").TrimStart("\/")
                    LineNumber = $i + 1
                    Link = $m.Value
                    Target = $targetFile
                }
            }
        }
    }
}

if ($brokenLinks.Count -eq 0) {
    Write-Host "    [OK] Sucesso: $totalLinks wikilinks analisados, 0 links quebrados." -ForegroundColor Green
} else {
    Write-Host "    [FALHA] $($brokenLinks.Count) wikilink(s) quebrado(s) encontrado(s):" -ForegroundColor Red
    foreach ($bl in $brokenLinks) {
        Write-Host "        - $($bl.File):$($bl.LineNumber) -> '$($bl.Link)' (Alvo nao encontrado: '$($bl.Target)')" -ForegroundColor Red
    }
    $errorsFound += $brokenLinks.Count
}

# -----------------------------------------------------------------
# Verificacao 2: Pipes desescapados em tabelas Markdown
# -----------------------------------------------------------------
Write-Host "`n[2/6] Verificando escape de pipes dentro de links em tabelas..." -ForegroundColor White
$unescapedPipes = @()

foreach ($f in $docFiles) {
    $lines = Get-Content $f.FullName -Encoding UTF8
    for ($i = 0; $i -lt $lines.Count; $i++) {
        $line = $lines[$i]
        if ($line -match '^\s*\|.*\|\s*$') {
            $regexMatches = [regex]::Matches($line, '\[\[([^\]]+)\]\]')
            foreach ($m in $regexMatches) {
                $inner = $m.Groups[1].Value
                if ($inner -match '(?<!\\)\|') {
                    $unescapedPipes += [PSCustomObject]@{
                        File = $f.FullName.Replace($RepoRoot, "").TrimStart("\/")
                        LineNumber = $i + 1
                        Link = $m.Value
                    }
                }
            }
        }
    }
}

if ($unescapedPipes.Count -eq 0) {
    Write-Host "    [OK] Sucesso: 0 pipes desescapados encontrados em celulas de tabelas." -ForegroundColor Green
} else {
    Write-Host "    [FALHA] $($unescapedPipes.Count) pipe(s) desescapado(s) em tabelas:" -ForegroundColor Red
    foreach ($up in $unescapedPipes) {
        Write-Host "        - $($up.File):$($up.LineNumber) -> '$($up.Link)'" -ForegroundColor Red
    }
    $errorsFound += $unescapedPipes.Count
}

# -----------------------------------------------------------------
# Verificacao 3: 40 Decisoes Formais
# -----------------------------------------------------------------
Write-Host "`n[3/6] Verificando contagem de Decisoes Formais (Esperado: 40)..." -ForegroundColor White
$decisionFiles = Get-ChildItem (Join-Path $DocsPath "decisions") -Filter *.md
$decisionsFound = @()

foreach ($f in $decisionFiles) {
    $lines = Get-Content $f.FullName -Encoding UTF8
    foreach ($line in $lines) {
        if ($line -match '^#{1,4}\s+((?:D|DS|DD|DM|DA|DL|DY)-[0-9]{2})\b') {
            $decisionsFound += $matches[1]
        }
    }
}

$uniqueDecisions = $decisionsFound | Select-Object -Unique | Sort-Object
$expectedDecisionRanges = [ordered]@{
    'D'  = 6  # D-01..D-06
    'DS' = 6  # DS-01..DS-06
    'DD' = 6  # DD-01..DD-06
    'DM' = 5  # DM-01..DM-05
    'DA' = 6  # DA-01..DA-06
    'DL' = 5  # DL-01..DL-05
    'DY' = 6  # DY-01..DY-06
}

$decErrors = 0
foreach ($p in $expectedDecisionRanges.Keys) {
    $countForPrefix = ($uniqueDecisions | Where-Object { $_ -match "^$p-[0-9]{2}" }).Count
    $expected = $expectedDecisionRanges[$p]
    if ($countForPrefix -ne $expected) {
        Write-Host "        [FALHA] Decisoes ${p}: esperado $expected, encontrado $countForPrefix" -ForegroundColor Red
        $decErrors++
    }
}

if ($uniqueDecisions.Count -eq 40 -and $decErrors -eq 0) {
    Write-Host "    [OK] Sucesso: Exatamente 40 decisoes formais identificadas e validadas." -ForegroundColor Green
} else {
    Write-Host "    [FALHA] Esperadas 40 decisoes unicas, encontradas $($uniqueDecisions.Count)." -ForegroundColor Red
    $errorsFound++
}

# -----------------------------------------------------------------
# Verificacao 4: 62 Casos de Uso
# -----------------------------------------------------------------
Write-Host "`n[4/6] Verificando contagem de Casos de Uso (Esperado: 62 UC-01..UC-62)..." -ForegroundColor White
$usecaseFiles = Get-ChildItem (Join-Path $DocsPath "modeling/usecases") -Filter *.md
$ucsFound = @()

foreach ($f in $usecaseFiles) {
    $lines = Get-Content $f.FullName -Encoding UTF8
    foreach ($line in $lines) {
        if ($line -match '^#{1,4}\s+.*?\b(UC-[0-9]{2})\b') {
            $ucsFound += $matches[1]
        }
    }
}

$uniqueUCs = $ucsFound | Select-Object -Unique | Sort-Object

if ($uniqueUCs.Count -eq 62) {
    Write-Host "    [OK] Sucesso: Exatamente 62 casos de uso identificados (UC-01 a UC-62)." -ForegroundColor Green
} else {
    Write-Host "    [FALHA] Esperados 62 casos de uso unicos, encontrados $($uniqueUCs.Count)." -ForegroundColor Red
    $errorsFound++
}

# -----------------------------------------------------------------
# Verificacao 5: 91 Invariantes de Dominio
# -----------------------------------------------------------------
Write-Host "`n[5/6] Verificando presenca dos 91 Invariantes de Dominio..." -ForegroundColor White
$allContent = ($docFiles | ForEach-Object { Get-Content $_.FullName -Raw -Encoding UTF8 }) -join "`n"

$expectedInvariants = [ordered]@{
    'K'  = @(1..7  | ForEach-Object { "K-{0:D2}" -f $_ })
    'Q'  = @(1..11 | ForEach-Object { "Q-{0:D2}" -f $_ })
    'S'  = @(1..6  | ForEach-Object { "S-{0:D2}" -f $_ })
    'A'  = @(1..12 | ForEach-Object { "A-{0:D2}" -f $_ })
    'P'  = @(1..10 | ForEach-Object { "P-{0:D2}" -f $_ })
    'M'  = @(1..10 | ForEach-Object { "M-{0:D2}" -f $_ })
    'AI' = @(1..12 | ForEach-Object { "AI-{0:D2}" -f $_ })
    'L'  = @(1..11 | ForEach-Object { "L-{0:D2}" -f $_ })
    'Y'  = @(1..12 | ForEach-Object { "Y-{0:D2}" -f $_ })
}

$missingInvariants = @()
$totalExpectedInvariants = 0

foreach ($prefix in $expectedInvariants.Keys) {
    $list = $expectedInvariants[$prefix]
    $totalExpectedInvariants += $list.Count
    foreach ($id in $list) {
        $escapedId = [regex]::Escape($id)
        # Invariantes definidos em celulas de tabela (| `K-01` | ou | K-01 |), titulos ou listas
        $pattern = '(?:\||\#|\-|\*)\s*[`*]?\s*' + $escapedId + '\b'
        if (-not ($allContent -match $pattern)) {
            $missingInvariants += $id
        }
    }
}

if ($missingInvariants.Count -eq 0 -and $totalExpectedInvariants -eq 91) {
    Write-Host "    [OK] Sucesso: Todos os 91 invariantes de dominio confirmados presentes na documentacao." -ForegroundColor Green
} else {
    Write-Host "    [FALHA] $($missingInvariants.Count) invariante(s) ausente(s) da documentacao:" -ForegroundColor Red
    Write-Host "        $($missingInvariants -join ', ')" -ForegroundColor Red
    $errorsFound += $missingInvariants.Count
}

# -----------------------------------------------------------------
# Verificacao 6: 17 Tabelas DDL no SQLite
# -----------------------------------------------------------------
Write-Host "`n[6/6] Verificando declaracao das 17 Tabelas SQLite (14 primarias + 3 derivadas)..." -ForegroundColor White
$sqliteDoc = Join-Path $DocsPath "architecture/persistencia-sqlite.md"
$sqliteContent = Get-Content $sqliteDoc -Raw -Encoding UTF8

$expectedTables = @(
    'disciplines', 'subjects', 'subtopics', 'questions', 'question_classifications',
    'simulations', 'attempts', 'attempt_responses', 'answer_revisions',
    'study_materials', 'skills', 'ai_conversations', 'sync_tombstones', 'sync_conflicts',
    'derived_weak_points', 'derived_rag_chunks', 'derived_rag_chunks_fts'
)

$tablesFound = @()
$tableMatches = [regex]::Matches($sqliteContent, 'CREATE\s+(?:VIRTUAL\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-z_]+)', [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
foreach ($tm in $tableMatches) {
    $tablesFound += $tm.Groups[1].Value.ToLower()
}

$missingTables = @()
foreach ($tbl in $expectedTables) {
    if (-not ($tablesFound -contains $tbl)) {
        $missingTables += $tbl
    }
}

if ($missingTables.Count -eq 0 -and $expectedTables.Count -eq 17) {
    Write-Host "    [OK] Sucesso: Todas as 17 tabelas (14 primarias + 3 derivadas) declaradas no schema DDL." -ForegroundColor Green
} else {
    Write-Host "    [FALHA] $($missingTables.Count) tabela(s) ausente(s) no schema SQLite:" -ForegroundColor Red
    Write-Host "        $($missingTables -join ', ')" -ForegroundColor Red
    $errorsFound += $missingTables.Count
}

# -----------------------------------------------------------------
# Sumario Final e Exit Code
# -----------------------------------------------------------------
Write-Host "`n=================================================================" -ForegroundColor Cyan
if ($errorsFound -eq 0) {
    Write-Host "   AUDITORIA CONCLUIDA COM SUCESSO! (0 erros encontrados)        " -ForegroundColor Green
    Write-Host "=================================================================`n" -ForegroundColor Cyan
    exit 0
} else {
    Write-Host "   AUDITORIA FALHOU COM $errorsFound ERRO(S)!                     " -ForegroundColor Red
    Write-Host "=================================================================`n" -ForegroundColor Cyan
    exit 1
}
