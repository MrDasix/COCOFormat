# Small helper around headless Chrome, for tests and screenshots. No other tools needed.
#   chrome.ps1 dom  tools/test.html
#   chrome.ps1 shot index.html out.png 1440 900
param([string]$Mode, [string]$Page, [string]$Out, [int]$W = 1440, [int]$H = 900, [int]$Budget = 6000, [switch]$Dark)
$site = Split-Path $PSScriptRoot -Parent
$url = 'file:///' + ($site -replace '\\', '/') + '/' + $Page
$chrome = "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
$common = @('--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', '--allow-file-access-from-files', "--user-data-dir=$env:TEMP\coco-chrome", "--virtual-time-budget=$Budget")
if ($Dark) { $common += '--blink-settings=preferredColorScheme=0' }
if ($Mode -eq 'shot') {
  & $chrome @common "--window-size=$W,$H" "--screenshot=$Out" $url | Out-Null
  if (Test-Path $Out) { "$Out $((Get-Item $Out).Length) bytes" } else { 'no screenshot' }
} else {
  [Console]::OutputEncoding = [Text.Encoding]::UTF8
  $dom = & $chrome @common --dump-dom $url | Out-String
  if ($dom -match '(?s)<pre id="out">(.*?)</pre>') { [Net.WebUtility]::HtmlDecode($matches[1]) } else { $dom }
}
