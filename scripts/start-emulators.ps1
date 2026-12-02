# Starts the private local copy of Firebase (sign-in, database, functions).
# Uses the demo- project id, so nothing here can reach the real project.
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$jdk = Get-ChildItem 'C:\Program Files\Eclipse Adoptium' -Directory -Filter 'jdk-21*' | Select-Object -First 1
if ($jdk) {
  $env:JAVA_HOME = $jdk.FullName
  $env:PATH = "$($jdk.FullName)\bin;$env:PATH"
}
$args_ = @('emulators:start', '--project', 'demo-golf', '--only', 'auth,firestore,functions', '--export-on-exit', '.emulator-data')
if (Test-Path '.emulator-data\firebase-export-metadata.json') { $args_ += @('--import', '.emulator-data') }
& '.\node_modules\.bin\firebase.cmd' @args_
