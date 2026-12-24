param(
  [Parameter(Mandatory = $true)][string]$Action,
  [string]$Query = '',
  [string]$Path = ''
)
$ErrorActionPreference = 'Stop'
$KEYEVENTF_KEYUP = 2

if ($Action -in @('volume_up', 'volume_down', 'mute', 'play_pause', 'next', 'prev', 'show_desktop')) {
  Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class KikuNative {
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
}
"@
  function Send-Vk([byte]$vk, [int]$times = 1) {
    for ($i = 0; $i -lt $times; $i++) {
      [KikuNative]::keybd_event($vk, 0, 0, [UIntPtr]::Zero)
      Start-Sleep -Milliseconds 30
      [KikuNative]::keybd_event($vk, 0, $KEYEVENTF_KEYUP, [UIntPtr]::Zero)
      Start-Sleep -Milliseconds 40
    }
  }
  switch ($Action) {
    'volume_up' { Send-Vk 0xAF 6 }
    'volume_down' { Send-Vk 0xAE 6 }
    'mute' { Send-Vk 0xAD 1 }
    'play_pause' { Send-Vk 0xB3 1 }
    'next' { Send-Vk 0xB0 1 }
    'prev' { Send-Vk 0xB1 1 }
    'show_desktop' {
      [KikuNative]::keybd_event(0x5B, 0, 0, [UIntPtr]::Zero)
      Start-Sleep -Milliseconds 60
      Send-Vk 0x44 1
      Start-Sleep -Milliseconds 60
      [KikuNative]::keybd_event(0x5B, 0, $KEYEVENTF_KEYUP, [UIntPtr]::Zero)
    }
  }
  exit 0
}

switch ($Action) {
  'lock' {
    rundll32.exe user32.dll,LockWorkStation
    exit 0
  }
  'screenshot' {
    if (-not $Path) { exit 2 }
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    try {
      $g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
      $bmp.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
      $g.Dispose()
      $bmp.Dispose()
    }
    exit 0
  }
  'empty_recycle' {
    try {
      Clear-RecycleBin -Force -ErrorAction Stop
      exit 0
    } catch {
      exit 2
    }
  }
  'open-app' {
    if (-not $Query) { exit 2 }
    $q = $Query.ToLowerInvariant()
    $dirs = @("$env:APPDATA\Microsoft\Windows\Start Menu\Programs", "$env:ProgramData\Microsoft\Windows\Start Menu\Programs")
    $shortcuts = @()
    foreach ($d in $dirs) {
      if (Test-Path $d) {
        $shortcuts += Get-ChildItem -Path $d -Recurse -Filter *.lnk -ErrorAction SilentlyContinue
      }
    }
    $shortcuts = $shortcuts | Where-Object { $_.BaseName -notmatch 'uninstall|\u0443\u0434\u0430\u043b\u0438\u0442\u044c|\u0434\u0435\u0438\u043d\u0441\u0442\u0430\u043b\u043b' }
    $match = $shortcuts | Where-Object { $_.BaseName.ToLowerInvariant() -eq $q } | Select-Object -First 1
    if (-not $match) {
      $match = $shortcuts | Where-Object { $_.BaseName.ToLowerInvariant().StartsWith($q) } | Sort-Object { $_.BaseName.Length } | Select-Object -First 1
    }
    if (-not $match) {
      $match = $shortcuts | Where-Object { $_.BaseName.ToLowerInvariant().Contains($q) } | Sort-Object { $_.BaseName.Length } | Select-Object -First 1
    }
    if (-not $match) { exit 2 }
    Start-Process -FilePath $match.FullName
    exit 0
  }
  'close-app' {
    if (-not $Query) { exit 2 }
    $procs = Get-Process -ErrorAction SilentlyContinue | Where-Object {
      $_.MainWindowHandle -ne 0 -and ($_.ProcessName -ieq $Query -or $_.MainWindowTitle -like "*$Query*")
    }
    $closed = $false
    foreach ($proc in @($procs)) {
      try {
        if ($proc.CloseMainWindow()) { $closed = $true }
      } catch { }
    }
    if ($closed) { exit 0 } else { exit 2 }
  }
  default { exit 3 }
}
