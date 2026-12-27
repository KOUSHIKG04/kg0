# Installs kg0 from npm on Windows:
#   irm https://raw.githubusercontent.com/KOUSHIKG04/kg0/main/install.ps1 | iex
# Uses throw, not exit: exit would close the window of whoever runs it through iex.
& {
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw 'kg0: Node.js 20 or newer is required. Get it from https://nodejs.org'
  }
  $version = node -p 'process.versions.node'
  if ([int]($version -split '\.')[0] -lt 20) {
    throw "kg0: Node.js 20 or newer is required, found $version. Update it from https://nodejs.org"
  }

  Write-Host 'Installing kg0...'
  # npm.cmd, because the default execution policy blocks npm.ps1.
  npm.cmd install -g '@koushikg04/kg0'
  if ($LASTEXITCODE -ne 0) { throw 'kg0: npm could not install kg0. See the npm error above.' }

  Write-Host ''
  Write-Host 'kg0 is installed. Open a project folder and run: kg0'
  Write-Host 'If PowerShell says running scripts is disabled, run: kg0.cmd'
}
