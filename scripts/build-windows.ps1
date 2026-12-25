<#
.SYNOPSIS
  Builds the moho Windows installer natively on Windows (MSVC), no Linux needed.

.DESCRIPTION
  The other way to get a Windows build is scripts/build-daemon-win.sh, which
  cross-compiles with mingw-w64 from Linux (that is what CI does). This is the
  same product built the other way round: the nobilis daemon for the
  x86_64-pc-windows-msvc target, then the Electron app, then the NSIS installer.

  Works in Windows PowerShell 5.1 and in PowerShell 7+. Run it from anywhere:

      powershell -ExecutionPolicy Bypass -File scripts\build-windows.ps1
      npm run build:windows          # the same
      npm run build:windows:dev      # -Dev: a debug daemon, much faster to build

  What has to be installed first (the script finds each one, says which is
  missing and how to get it, and wires up PATH and the environment variables
  the build scripts read - you do not set any of them yourself):

    Rust (MSVC host)   https://rustup.rs  - the default host must be
                       x86_64-pc-windows-msvc, not -gnu
    Visual Studio C++  "Desktop development with C++" workload (Build Tools
                       are enough). Brings the MSVC compiler, the Windows SDK
                       and usually CMake. The script loads its environment
                       (VsDevCmd) itself, so a plain PowerShell window is fine.
    CMake              for BoringSSL (Signal's number lookup). Visual Studio's
                       copy is used when nothing else is on PATH.
    NASM               for BoringSSL's assembly.   winget install NASM.NASM
    protoc             protobuf compiler, 3.15 or newer (the Signal crates use
                       proto3 `optional`).          winget install Google.Protobuf
    LLVM / libclang    for BoringSSL's bindgen.     winget install LLVM.LLVM
    Node.js 22.12, git and the nobilis submodule: git submodule update --init --recursive

  Steps, each skippable for fast iteration:

    1. node_modules: `npm ci --ignore-scripts`. No dependency's install script
       runs. Only the two binary fetches moho needs are run, by hand, below.
    2. RingRTC's prebuilt native library, downloaded by its own fetch script and
       then checked again here against the SHA-256 its package.json pins
       (config.prebuildChecksum), and Electron's binary (install.js, which
       checks the download against Electron's published SHASUMS256).
    3. The daemon: cargo build --locked, to nobilis\target\release\nobilis.exe
       (-Dev: a debug build, copied to that same path, which is where the
       packager looks). Skip with -SkipDaemon to reuse the one already there.
    4. The window: electron-vite build.
    5. The installer: electron-builder --win nsis -> dist\moho-<build>.exe.
       Skip with -SkipInstaller. It is not code-signed, by decision.

  Gotchas this script handles, in case you build by hand instead:

    - protobuf-parse looks for `protoc` on PATH and ignores the PROTOC variable,
      so the directory holding protoc.exe is put on PATH (PROTOC is set as well,
      for the crates that do read it).
    - `npm run pack:win` is POSIX shell syntax and does not run from cmd.exe or
      PowerShell. Use `npm run build:windows`.
    - Windows PowerShell 5.1 turns a native program's stderr into error records
      when output is redirected or $ErrorActionPreference is 'Stop' - and cargo,
      npm and node all write progress to stderr. Every native call here is made
      with errors set to Continue and judged by its exit code only.
    - A Windows machine with a long checkout path can hit MAX_PATH deep inside
      target\. Build from something short like C:\src\moho.
    - electron-builder unpacks a tool bundle that contains symlinks. If packaging
      stops with "Cannot create symbolic link", turn on Developer Mode in
      Windows Settings (or run the build from an elevated prompt) and run again.

.PARAMETER Dev
  A debug daemon (cargo build without --release). Quicker to build, slower and
  bigger to run; the installer says "development" in its name either way when
  built from a non-release checkout.

.PARAMETER SkipDaemon
  Do not build the daemon; package the nobilis\target\release\nobilis.exe that
  is already there (the script stops if there is none).

.PARAMETER SkipInstaller
  Build the daemon and the window but do not package the NSIS installer.

.PARAMETER ForceInstall
  Run `npm ci` even when node_modules looks current.
#>
[CmdletBinding()]
param(
  [switch]$Dev,
  [switch]$SkipDaemon,
  [switch]$SkipInstaller,
  [switch]$ForceInstall
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'

$Root = [IO.Path]::GetFullPath([IO.Path]::Combine($PSScriptRoot, '..'))
$Nobilis = [IO.Path]::Combine($Root, 'nobilis')
$Manifest = [IO.Path]::Combine($Nobilis, 'Cargo.toml')
$MsvcTarget = 'x86_64-pc-windows-msvc'

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

function Write-Step([string]$Text) { Write-Host ''; Write-Host "==> $Text" -ForegroundColor Cyan }
function Write-Info([string]$Text) { Write-Host "    $Text" }

function Stop-Build([string]$Text) {
  Write-Host ''
  Write-Host "error: $Text" -ForegroundColor Red
  exit 1
}

$script:NativeExit = 0

# Run a native program and judge it by its exit code, nothing else.
#
# Windows PowerShell 5.1 wraps each line a native program writes to stderr in an
# error record when its output is redirected, and with $ErrorActionPreference =
# 'Stop' the first one becomes a terminating error - a successful `cargo build`
# "fails" on its first progress line. So errors are set to Continue around the
# call, and $LASTEXITCODE is the only verdict. -Capture returns stdout and
# stderr together as plain strings (an array, one per line); without it the
# program writes straight to the console.
function Invoke-Native {
  param(
    [Parameter(Mandatory = $true)][string]$Exe,
    [string[]]$Arguments = @(),
    [switch]$Capture,
    [switch]$AllowFailure
  )
  $saved = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  $out = @()
  $code = 0
  try {
    if ($Capture) {
      $out = @(& $Exe @Arguments 2>&1 | ForEach-Object { "$_" })
    } else {
      # Out-Host, so the program's output is shown and is not part of what this
      # function returns.
      & $Exe @Arguments | Out-Host
    }
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $saved
  }
  $script:NativeExit = $code
  if ($code -ne 0 -and -not $AllowFailure) {
    $shown = ($Arguments -join ' ')
    if ($Capture -and $out.Count -gt 0) { $out | Select-Object -Last 20 | ForEach-Object { Write-Host "    $_" } }
    Stop-Build "$Exe $shown failed with exit code $code"
  }
  if ($Capture) {
    # Wrapped, so a one-line answer is still a list to the caller.
    return , $out
  }
  return $code
}

# The first existing path of a list.
function Find-File([string[]]$Candidates) {
  foreach ($c in $Candidates) {
    if ($c -and (Test-Path -LiteralPath $c -PathType Leaf)) { return $c }
  }
  return $null
}

function Find-OnPath([string]$Name) {
  $cmd = Get-Command $Name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($cmd) { return $cmd.Source }
  return $null
}

# Put a directory first on PATH, once.
function Add-ToPath([string]$Dir) {
  if (-not $Dir) { return }
  $have = @($env:PATH -split ';' | Where-Object { $_ })
  foreach ($h in $have) {
    if ($h.TrimEnd('\') -ieq $Dir.TrimEnd('\')) { return }
  }
  $env:PATH = "$Dir;$env:PATH"
}

function Get-VersionNumber([string]$Text) {
  if ($Text -match '(\d+)\.(\d+)(?:\.(\d+))?') {
    $patch = 0
    if ($Matches[3]) { $patch = [int]$Matches[3] }
    return New-Object System.Version -ArgumentList @([int]$Matches[1], [int]$Matches[2], $patch)
  }
  return $null
}

# ---------------------------------------------------------------------------
# Finding the tools
# ---------------------------------------------------------------------------

function Find-Node {
  Write-Step 'Node.js, npm, git'
  $node = Find-OnPath 'node'
  if (-not $node) { Stop-Build 'node not found. Install Node.js 22 (winget install OpenJS.NodeJS.LTS) and open a new terminal.' }
  $nodeVersion = (Invoke-Native $node @('--version') -Capture)[0]
  $parsed = Get-VersionNumber $nodeVersion
  if ($parsed -and $parsed -lt [version]'22.12.0') { Stop-Build "Node.js $nodeVersion is too old; the packager needs 22.12 or newer." }
  Write-Info "node $nodeVersion  ($node)"

  # npm.cmd rather than npm.ps1: the .ps1 shim is what a restrictive execution
  # policy blocks, and it adds nothing.
  $npm = Find-OnPath 'npm.cmd'
  if (-not $npm) { $npm = Find-OnPath 'npm' }
  if (-not $npm) { Stop-Build 'npm not found next to node. Reinstall Node.js.' }
  Write-Info "npm  $npm"

  $git = Find-OnPath 'git'
  if (-not $git) { Write-Info 'git not found - the installer will be named after "unknown" instead of the commit' }
  return @{ Node = $node; Npm = $npm; Git = $git }
}

function Find-Rust {
  Write-Step 'Rust'
  $cargoHome = $env:CARGO_HOME
  if (-not $cargoHome) { $cargoHome = [IO.Path]::Combine($env:USERPROFILE, '.cargo') }
  $cargo = Find-File @(
    [IO.Path]::Combine($cargoHome, 'bin', 'cargo.exe'),
    [IO.Path]::Combine($env:USERPROFILE, '.cargo', 'bin', 'cargo.exe'),
    (Find-OnPath 'cargo')
  )
  if (-not $cargo) { Stop-Build 'cargo not found. Install Rust from https://rustup.rs (choose the MSVC toolchain), then open a new terminal.' }
  Add-ToPath (Split-Path $cargo -Parent)

  # Asked rather than assumed: a rustup shim with no toolchain behind it still
  # exists as a file.
  $version = Invoke-Native $cargo @('--version') -Capture -AllowFailure
  if ($script:NativeExit -ne 0) { Stop-Build "cargo at $cargo does not run. Install a toolchain: rustup default stable-$MsvcTarget" }
  Write-Info $version[0]

  $rustc = Find-File @([IO.Path]::Combine((Split-Path $cargo -Parent), 'rustc.exe'), (Find-OnPath 'rustc'))
  if (-not $rustc) { Stop-Build 'rustc not found next to cargo. Run: rustup default stable' }
  $verbose = Invoke-Native $rustc @('-vV') -Capture
  $host_ = ($verbose | Where-Object { $_ -match '^host:' } | Select-Object -First 1)
  if (-not $host_) { Stop-Build 'rustc -vV did not say which host it is.' }
  $hostTriple = ($host_ -replace '^host:\s*', '').Trim()
  if ($hostTriple -ne $MsvcTarget) {
    Stop-Build "the Rust host is $hostTriple, but this build is for $MsvcTarget. Run: rustup default stable-$MsvcTarget"
  }
  Write-Info "host $hostTriple"
  return $cargo
}

# Brings the MSVC compiler, linker, Windows SDK (and Visual Studio's own CMake)
# into this process, the way a "Developer PowerShell" would - but from a plain
# one.
function Import-VisualStudio {
  Write-Step 'Visual Studio C++ (MSVC)'
  if ($env:VSCMD_VER -and (Find-OnPath 'cl.exe')) {
    Write-Info "already in a developer prompt (VS $($env:VSCMD_VER))"
    return
  }

  $vswhere = Find-File @([IO.Path]::Combine(${env:ProgramFiles(x86)}, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe'))
  $install = $null
  if ($vswhere) {
    $found = Invoke-Native $vswhere @('-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath') -Capture -AllowFailure
    $install = @($found | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Container) }) | Select-Object -First 1
  }
  if (-not $install) {
    if (Find-OnPath 'cl.exe') {
      Write-Info 'cl.exe is already on PATH - using it as it is'
      return
    }
    Stop-Build ("no Visual Studio with the C++ tools found. Install the Build Tools with the C++ workload:`n" +
      "      winget install Microsoft.VisualStudio.2022.BuildTools --override ""--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended""`n" +
      '    (or add "Desktop development with C++" in the Visual Studio Installer), then run this again.')
  }

  $vsdevcmd = Find-File @([IO.Path]::Combine($install, 'Common7', 'Tools', 'VsDevCmd.bat'))
  if (-not $vsdevcmd) { Stop-Build "VsDevCmd.bat is missing from $install - repair the Visual Studio installation." }
  Write-Info "Visual Studio at $install"

  # A throwaway batch file instead of one long `cmd /c "..."` line: quoting a
  # path with spaces through PowerShell 5.1 into cmd is unreliable, a file is not.
  $bat = [IO.Path]::Combine($env:TEMP, "moho-vsdev-$PID.cmd")
  $lines = @(
    '@echo off',
    ('call "{0}" -arch=x64 -host_arch=x64 -no_logo >nul' -f $vsdevcmd),
    'if errorlevel 1 exit /b 1',
    'set'
  )
  [IO.File]::WriteAllLines($bat, $lines, (New-Object System.Text.ASCIIEncoding))
  try {
    $envDump = Invoke-Native 'cmd.exe' @('/d', '/c', $bat) -Capture -AllowFailure
    if ($script:NativeExit -ne 0) { Stop-Build 'VsDevCmd.bat failed. Repair the Visual Studio installation, or run this from a "x64 Native Tools Command Prompt".' }
  } finally {
    Remove-Item -LiteralPath $bat -Force -ErrorAction SilentlyContinue
  }
  foreach ($line in $envDump) {
    $eq = $line.IndexOf('=')
    if ($eq -gt 0) {
      [Environment]::SetEnvironmentVariable($line.Substring(0, $eq), $line.Substring($eq + 1), 'Process')
    }
  }
  if (-not (Find-OnPath 'cl.exe')) {
    Stop-Build 'VsDevCmd ran but there is still no cl.exe - the "MSVC v143 x64/x86 build tools" component is missing; add it in the Visual Studio Installer.'
  }
  Write-Info "cl.exe  $(Find-OnPath 'cl.exe')"
}

function Find-CMake {
  Write-Step 'CMake'
  $cmake = Find-File @(
    (Find-OnPath 'cmake.exe'),
    [IO.Path]::Combine($env:ProgramFiles, 'CMake', 'bin', 'cmake.exe')
  )
  if (-not $cmake) {
    Stop-Build ("cmake not found. Install it (winget install Kitware.CMake) or add the Visual Studio component`n" +
      '    "C++ CMake tools for Windows", then run this again.')
  }
  Add-ToPath (Split-Path $cmake -Parent)
  $env:CMAKE = $cmake
  Write-Info "cmake  $cmake"
}

function Find-Nasm {
  Write-Step 'NASM'
  $nasm = Find-File @(
    $(if ($env:NASM) { $env:NASM } else { $null }),
    (Find-OnPath 'nasm.exe'),
    [IO.Path]::Combine($env:ProgramFiles, 'NASM', 'nasm.exe'),
    [IO.Path]::Combine(${env:ProgramFiles(x86)}, 'NASM', 'nasm.exe'),
    [IO.Path]::Combine($env:LOCALAPPDATA, 'bin', 'NASM', 'nasm.exe'),
    [IO.Path]::Combine($env:LOCALAPPDATA, 'Programs', 'NASM', 'nasm.exe'),
    [IO.Path]::Combine($env:USERPROFILE, 'scoop', 'shims', 'nasm.exe'),
    'C:\ProgramData\chocolatey\bin\nasm.exe'
  )
  if (-not $nasm) {
    Stop-Build ("nasm not found - BoringSSL's assembly needs it. Install it: winget install NASM.NASM`n" +
      '    (or choco install nasm), then open a new terminal - or set NASM to nasm.exe.')
  }
  Add-ToPath (Split-Path $nasm -Parent)
  $env:NASM = $nasm
  Write-Info (Invoke-Native $nasm @('-v') -Capture)[0]
}

function Find-Protoc {
  Write-Step 'protoc'
  $protoc = Find-File @(
    $(if ($env:PROTOC) { $env:PROTOC } else { $null }),
    (Find-OnPath 'protoc.exe'),
    [IO.Path]::Combine($env:LOCALAPPDATA, 'protoc', 'bin', 'protoc.exe'),
    [IO.Path]::Combine($env:ProgramFiles, 'protoc', 'bin', 'protoc.exe'),
    [IO.Path]::Combine($env:USERPROFILE, 'protoc', 'bin', 'protoc.exe'),
    [IO.Path]::Combine($env:USERPROFILE, 'scoop', 'shims', 'protoc.exe'),
    'C:\ProgramData\chocolatey\bin\protoc.exe'
  )
  if (-not $protoc) {
    Stop-Build ("protoc not found. Install it (winget install Google.Protobuf), or unpack a release from`n" +
      '    https://github.com/protocolbuffers/protobuf/releases and set PROTOC to its bin\protoc.exe.')
  }
  $say = (Invoke-Native $protoc @('--version') -Capture)[0]
  $parsed = Get-VersionNumber $say
  # proto3 `optional` is refused before 3.15 without a flag the Signal crates'
  # build scripts do not pass; CI pins 29.3 for the same reason.
  $oldest = New-Object System.Version -ArgumentList @(3, 15, 0)
  if (-not $parsed -or $parsed -lt $oldest) {
    Stop-Build "$say at $protoc is too old - the Signal crates need protoc 3.15 or newer (CI uses 29.3)."
  }
  # protobuf-parse runs `protoc` found on PATH and ignores PROTOC, so the
  # directory has to be on PATH whatever PROTOC says. First, so an old protoc
  # elsewhere on PATH cannot win.
  $bin = Split-Path $protoc -Parent
  Add-ToPath $bin
  $env:PROTOC = $protoc
  $include = [IO.Path]::Combine((Split-Path $bin -Parent), 'include')
  if (Test-Path -LiteralPath $include -PathType Container) { $env:PROTOC_INCLUDE = $include }
  Write-Info "$say  ($protoc)"
}

function Find-Libclang {
  Write-Step 'LLVM / libclang'
  $dirs = @()
  if ($env:LIBCLANG_PATH) { $dirs += $env:LIBCLANG_PATH }
  $clang = Find-OnPath 'clang.exe'
  if ($clang) { $dirs += (Split-Path $clang -Parent) }
  $dirs += [IO.Path]::Combine($env:ProgramFiles, 'LLVM', 'bin')
  $dirs += [IO.Path]::Combine(${env:ProgramFiles(x86)}, 'LLVM', 'bin')
  $dirs += [IO.Path]::Combine($env:LOCALAPPDATA, 'Programs', 'LLVM', 'bin')
  $dirs += [IO.Path]::Combine($env:USERPROFILE, 'scoop', 'apps', 'llvm', 'current', 'bin')
  if ($env:VSINSTALLDIR) {
    # Visual Studio's own copy, from the "C++ Clang tools for Windows" component.
    $dirs += [IO.Path]::Combine($env:VSINSTALLDIR, 'VC', 'Tools', 'Llvm', 'x64', 'bin')
  }
  $hit = $null
  foreach ($d in $dirs) {
    if ($d -and (Test-Path -LiteralPath ([IO.Path]::Combine($d, 'libclang.dll')) -PathType Leaf)) { $hit = $d; break }
  }
  if (-not $hit) {
    Stop-Build ("libclang.dll not found - BoringSSL's bindgen needs LLVM. Install it: winget install LLVM.LLVM`n" +
      '    then open a new terminal, or set LIBCLANG_PATH to the folder holding libclang.dll (usually C:\Program Files\LLVM\bin).')
  }
  $env:LIBCLANG_PATH = $hit
  Write-Info "libclang  $hit"
}

# ---------------------------------------------------------------------------
# The steps
# ---------------------------------------------------------------------------

function Install-NodeModules($tools) {
  Write-Step 'node_modules'
  $modules = [IO.Path]::Combine($Root, 'node_modules')
  $lock = [IO.Path]::Combine($Root, 'package-lock.json')
  $installed = [IO.Path]::Combine($modules, '.package-lock.json')
  $current = $false
  if (-not $ForceInstall -and (Test-Path -LiteralPath $installed) -and (Test-Path -LiteralPath $lock)) {
    # npm rewrites its hidden lockfile on every install; newer than package-lock.json
    # (and than package.json) means nothing has changed since.
    $stamp = (Get-Item -LiteralPath $installed).LastWriteTimeUtc
    $current = ($stamp -ge (Get-Item -LiteralPath $lock).LastWriteTimeUtc) -and
      ($stamp -ge (Get-Item -LiteralPath ([IO.Path]::Combine($Root, 'package.json'))).LastWriteTimeUtc)
  }
  if ($current) {
    Write-Info 'up to date (use -ForceInstall to install again)'
    return
  }
  # --ignore-scripts: no dependency runs code on this machine at install time.
  # package.json's allowScripts names the three that need to (electron, esbuild,
  # RingRTC); of those only the first and last are run, deliberately, below -
  # esbuild's binary arrives as its own optional package.
  Push-Location $Root
  try {
    Invoke-Native $tools.Npm @('ci', '--ignore-scripts', '--no-audit', '--no-fund') | Out-Null
  } finally { Pop-Location }
}

# RingRTC's install script, by hand, with a second look at what it fetched.
function Get-RingRtc($tools) {
  Write-Step 'RingRTC prebuilt library'
  $dir = [IO.Path]::Combine($Root, 'node_modules', '@signalapp', 'ringrtc')
  $pkgPath = [IO.Path]::Combine($dir, 'package.json')
  if (-not (Test-Path -LiteralPath $pkgPath)) { Stop-Build 'node_modules\@signalapp\ringrtc is missing - run with -ForceInstall.' }
  $pkg = Get-Content -LiteralPath $pkgPath -Raw | ConvertFrom-Json
  $wanted = $pkg.config.prebuildChecksum
  if (-not $wanted) { Stop-Build 'RingRTC names no prebuildChecksum in its package.json; refusing to fetch an unchecked binary.' }
  Write-Info "@signalapp/ringrtc $($pkg.version), sha256 $wanted"

  # The script reads its URL and checksum from these - npm sets them when it runs
  # an install script itself - and extracts into the working directory.
  $env:npm_package_json = $pkgPath
  $env:npm_package_version = [string]$pkg.version
  Push-Location $dir
  try {
    Invoke-Native $tools.Node @([IO.Path]::Combine('scripts', 'fetch-prebuild.js')) | Out-Null
  } finally {
    Pop-Location
    Remove-Item Env:\npm_package_json -ErrorAction SilentlyContinue
    Remove-Item Env:\npm_package_version -ErrorAction SilentlyContinue
  }

  # The fetch script checks what it downloads; this checks the archive the
  # extraction actually came from, whoever put it there (npm's own copy ships
  # one inside the package), against the same pinned hash.
  $archive = [IO.Path]::Combine($dir, 'scripts', 'prebuild.tar.gz')
  if (-not (Test-Path -LiteralPath $archive)) { Stop-Build "RingRTC's prebuild archive is missing after the fetch ($archive)." }
  $actual = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($actual -ne $wanted.ToLowerInvariant()) {
    Stop-Build "RingRTC's prebuild archive has sha256 $actual, expected $wanted. Delete $archive and run again."
  }
  $native = [IO.Path]::Combine($dir, 'build', 'win32', 'libringrtc-x64.node')
  if (-not (Test-Path -LiteralPath $native)) { Stop-Build "RingRTC fetched, but $native was not extracted." }
  Write-Info 'checksum verified; build\win32\libringrtc-x64.node present'
}

function Get-Electron($tools) {
  Write-Step 'Electron'
  $dir = [IO.Path]::Combine($Root, 'node_modules', 'electron')
  $install = [IO.Path]::Combine($dir, 'install.js')
  if (-not (Test-Path -LiteralPath $install)) { Stop-Build 'node_modules\electron is missing - run with -ForceInstall.' }
  # Its own postinstall: downloads the binary for this machine (checked against
  # Electron's published SHASUMS256) and does nothing when it is already there.
  Push-Location $dir
  try {
    Invoke-Native $tools.Node @('install.js') | Out-Null
  } finally { Pop-Location }
  if (-not (Test-Path -LiteralPath ([IO.Path]::Combine($dir, 'path.txt')))) { Stop-Build 'Electron did not install a binary (no path.txt).' }
  Write-Info 'Electron binary in place'
}

function Build-Daemon($cargo, $tools) {
  $profileName = 'release'
  if ($Dev) { $profileName = 'debug' }
  Write-Step "daemon (nobilis, $profileName)"
  if (-not (Test-Path -LiteralPath $Manifest)) {
    Stop-Build "nobilis\Cargo.toml is missing - the submodule is not checked out. Run: git submodule update --init --recursive"
  }

  # Whether this is a release build, decided by moho's checkout - see
  # scripts/build-daemon.sh. The daemon then reports its version, or "development".
  $channel = Invoke-Native $tools.Node @([IO.Path]::Combine($Root, 'scripts', 'version-label.mjs'), '--channel') -Capture
  $env:NOBILIS_CHANNEL = ($channel | Select-Object -Last 1).Trim()
  Write-Info "channel $($env:NOBILIS_CHANNEL)"

  $args_ = @('build', '--locked', '--manifest-path', $Manifest)
  if (-not $Dev) { $args_ = @('build', '--release', '--locked', '--manifest-path', $Manifest) }
  # From inside nobilis\: cargo reads .cargo\config.toml from the directory it runs
  # in, not from the manifest's, and nobilis's names the version a bundled libopus
  # reports. --locked: build exactly what Cargo.lock names.
  Push-Location $Nobilis
  try {
    Invoke-Native $cargo $args_ | Out-Null
  } finally { Pop-Location }

  $built = [IO.Path]::Combine($Nobilis, 'target', $profileName, 'nobilis.exe')
  $wanted = [IO.Path]::Combine($Nobilis, 'target', 'release', 'nobilis.exe')
  # Not merely "did cargo exit 0" - see build-daemon-win.sh.
  if (-not (Test-Path -LiteralPath $built)) { Stop-Build "no $built - the build did not produce one" }
  if ($built -ne $wanted) {
    # The packager reads nobilis\target\release\nobilis.exe whichever way this was built.
    Copy-Item -LiteralPath $built -Destination $wanted -Force
    Write-Info 'debug daemon copied to where the packager looks - a release build overwrites it'
  }
  Write-Info "daemon -> $wanted"
}

function Build-Window($tools) {
  Write-Step 'window (electron-vite build)'
  $vite = [IO.Path]::Combine($Root, 'node_modules', 'electron-vite', 'bin', 'electron-vite.js')
  if (-not (Test-Path -LiteralPath $vite)) { Stop-Build 'electron-vite is not installed - run with -ForceInstall.' }
  Push-Location $Root
  try {
    Invoke-Native $tools.Node @($vite, 'build') | Out-Null
  } finally { Pop-Location }
}

function Build-Installer($tools) {
  Write-Step 'installer (electron-builder, NSIS)'
  $wanted = [IO.Path]::Combine($Nobilis, 'target', 'release', 'nobilis.exe')
  if (-not (Test-Path -LiteralPath $wanted)) {
    Stop-Build "no $wanted to package - build the daemon first (drop -SkipDaemon)."
  }
  $builder = [IO.Path]::Combine($Root, 'node_modules', 'electron-builder', 'cli.js')
  if (-not (Test-Path -LiteralPath $builder)) { Stop-Build 'electron-builder is not installed - run with -ForceInstall.' }

  # The installer's name: package.json's artifactName reads MOHO_BUILD, which the
  # pack scripts set to the short commit, plus -dirty when the tree has changes.
  $build = 'unknown'
  if ($tools.Git) {
    $sha = Invoke-Native $tools.Git @('-C', $Root, 'rev-parse', '--short', 'HEAD') -Capture -AllowFailure
    if ($script:NativeExit -eq 0 -and $sha.Count -gt 0 -and $sha[0]) {
      $build = $sha[0].Trim()
      Invoke-Native $tools.Git @('-C', $Root, 'diff', '--quiet', 'HEAD') -AllowFailure | Out-Null
      if ($script:NativeExit -ne 0) { $build = "$build-dirty" }
    }
  }
  $env:MOHO_BUILD = $build
  # Not signed, by decision - and no hunting for a certificate to sign with.
  $env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'
  Write-Info "build $build"

  Push-Location $Root
  try {
    $code = Invoke-Native $tools.Node @($builder, '--win', 'nsis', '--publish', 'never') -AllowFailure
  } finally { Pop-Location }
  if ($code -ne 0) {
    Write-Host '    If it stopped on "Cannot create symbolic link": turn on Developer Mode in Windows Settings (or use an elevated prompt) and run again.' -ForegroundColor Yellow
    Stop-Build "electron-builder failed with exit code $code"
  }
  $made = @(Get-ChildItem -LiteralPath ([IO.Path]::Combine($Root, 'dist')) -Filter '*.exe' -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -like "moho-$build*" } | Sort-Object LastWriteTime -Descending)
  if ($made.Count -eq 0) { Stop-Build 'electron-builder finished but left no installer in dist\.' }
  return $made[0].FullName
}

# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

if ($PSVersionTable.PSEdition -eq 'Core' -and -not $IsWindows) {
  Stop-Build 'this builds the Windows app natively and has to run on Windows. From Linux, use npm run pack:win (a mingw cross-build).'
}
if ($Root.Length -gt 60) {
  Write-Host "warning: the checkout path is long ($($Root.Length) characters); Rust and CMake build trees can hit Windows' MAX_PATH. A short path such as C:\src\moho is safer." -ForegroundColor Yellow
}

$started = Get-Date
$tools = Find-Node
$cargo = $null
if (-not $SkipDaemon) {
  $cargo = Find-Rust
  Import-VisualStudio
  Find-CMake
  Find-Nasm
  Find-Protoc
  Find-Libclang
}

Install-NodeModules $tools
Get-RingRtc $tools
Get-Electron $tools
if (-not $SkipDaemon) { Build-Daemon $cargo $tools }
Build-Window $tools
$installer = $null
if (-not $SkipInstaller) { $installer = Build-Installer $tools }

Write-Host ''
Write-Host ('done in {0:N0} s' -f ((Get-Date) - $started).TotalSeconds) -ForegroundColor Green
if ($installer) { Write-Host "installer -> $installer" -ForegroundColor Green }
