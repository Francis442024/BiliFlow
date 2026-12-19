# DWM / window-state probe for a top-level window (Windows PowerShell 5.1).
# Reads the window style bits and the DWM attributes that decide
# rounded corners, shadow and the system backdrop (Mica).
#
# Usage (in a normal PowerShell window, app must be running):
#   powershell -ExecutionPolicy Bypass -File dwm-probe.ps1
#   powershell -ExecutionPolicy Bypass -File dwm-probe.ps1 -Watch      # re-print on every change
#   powershell -ExecutionPolicy Bypass -File dwm-probe.ps1 -Title Notepad
#
# Typical session with -Watch:
#   1. start with the app window in normal (windowed) state
#   2. maximize it, restore it  -> compare the lines
#   3. press F for fullscreen, press Esc            -> compare again
param(
  [string]$Title = 'BiliFlow',
  [switch]$Watch
)

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class DwmProbe {
  [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
  public static extern IntPtr GetWindowLongPtr(IntPtr h, int index);
  [DllImport("user32.dll")]
  public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("dwmapi.dll")]
  public static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int value, int size);
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left, Top, Right, Bottom; }
}
'@

function Get-Attr([IntPtr]$h, [int]$attr) {
  $v = 0
  $hr = [DwmProbe]::DwmGetWindowAttribute($h, $attr, [ref]$v, 4)
  if ($hr -ne 0) { return "err($hr)" }
  return $v
}

function Read-State([IntPtr]$h) {
  # GWL_STYLE = -16, GWL_EXSTYLE = -20
  $style = [int64][DwmProbe]::GetWindowLongPtr($h, -16) -band 0xFFFFFFFFL
  $ex = [int64][DwmProbe]::GetWindowLongPtr($h, -20) -band 0xFFFFFFFFL
  $r = New-Object DwmProbe+RECT
  [void][DwmProbe]::GetWindowRect($h, [ref]$r)
  [ordered]@{
    'rect'            = "$($r.Left),$($r.Top) $($r.Right - $r.Left)x$($r.Bottom - $r.Top)"
    'WS_POPUP'        = [bool]($style -band 0x80000000L)
    'WS_THICKFRAME'   = [bool]($style -band 0x00040000L)
    'WS_CAPTION'      = [bool]($style -band 0x00C00000L)
    'WS_MAXIMIZEBOX'  = [bool]($style -band 0x00010000L)
    'WS_MAXIMIZE'     = [bool]($style -band 0x01000000L)
    'EX_LAYERED'      = [bool]($ex -band 0x00080000L)
    'EX_NOREDIRECTIONBITMAP' = [bool]($ex -band 0x00200000L)
    'backdrop(38)'    = Get-Attr $h 38   # 0=auto 1=none 2=mica 3=acrylic 4=tabbed(Mica Alt)
    'corner(39)'      = Get-Attr $h 39   # 0=default 1=never 2=round 3=round-small
    'ncPolicy(2)'     = Get-Attr $h 2    # 1=enabled 2=disabled
    'cloaked(14)'     = Get-Attr $h 14   # non-zero = not visible to DWM
  }
}

function Find-Window([string]$title) {
  $p = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like "*$title*" } | Select-Object -First 1
  if ($p) { return $p.MainWindowHandle }
  return [IntPtr]::Zero
}

$h = Find-Window $Title
if ($h -eq [IntPtr]::Zero) { Write-Host "no top-level window with title like '*$Title*'"; exit 1 }

if (-not $Watch) {
  Read-State $h | Format-Table -AutoSize | Out-String -Width 200 | Write-Host
  exit 0
}

$last = ''
while ($true) {
  $h = Find-Window $Title
  if ($h -eq [IntPtr]::Zero) { Start-Sleep -Milliseconds 500; continue }
  $s = Read-State $h
  $text = ($s.GetEnumerator() | ForEach-Object { "$($_.Key)=$($_.Value)" }) -join '  '
  if ($text -ne $last) { Write-Host ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss.fff'), $text); $last = $text }
  Start-Sleep -Milliseconds 400
}
