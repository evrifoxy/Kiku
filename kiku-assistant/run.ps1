Set-Location -Path $PSScriptRoot
# Launcher for the Kiku voice assistant.
# Usage: .\run.ps1 [config]
#   without arguments - starts the assistant (npm start)
#   with argument "config" - opens the configuration interface (npm run configure)

if ($args.Count -gt 0 -and $args[0] -eq "config") {
  Write-Host "Opening configuration interface..."
  npm run configure
} else {
  Write-Host "Starting Kiku voice assistant..."
  npm start
}
