#requires -Version 7.0
#requires -PSEdition Core
param([Parameter(Mandatory=$true)][string]$TestPath)
$ErrorActionPreference='Stop'
$project=Split-Path -Parent $PSScriptRoot
$version=(Get-Content -LiteralPath (Join-Path $project 'package.json') -Raw|ConvertFrom-Json).version
if($version -notmatch '^\d+\.\d+\.\d+$'){throw '请使用数字版本号'}
$priorTemp=$env:TEMP
$priorTmp=$env:TMP
Push-Location -LiteralPath $project
try{
    $root=(Resolve-Path -LiteralPath $TestPath).Path
    $env:TEMP=$env:TMP=$root
    $archive=Join-Path $project "dist/Quill-$version-Portable-x64.zip"
    $fixture=Join-Path $root ('access-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
    [IO.Compression.ZipFile]::ExtractToDirectory($archive,$fixture)
    $compiler=Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    $exe=Join-Path $fixture 'AccessCheck.exe'
    $argsList=@('/nologo','/define:QUILL_SILENT_TEST','/target:winexe','/platform:x64','/optimize+','/codepage:65001','/utf8output','/win32icon:native\mark.ico','/win32manifest:native\app.manifest','/r:System.Windows.Forms.dll','/r:System.Drawing.dll','/r:System.Core.dll',"/out:$exe","/r:$fixture/Microsoft.Web.WebView2.Core.dll","/r:$fixture/Microsoft.Web.WebView2.WinForms.dll","/resource:$project/build/reader.js,reader.js","/resource:$project/build/watch.js,watch.js","/resource:$project/build/headers.json,headers.json",'/r:System.Web.Extensions.dll','native\common.cs','native\Access.cs','native\School.cs','native\Radar.cs','native\WatchWindow.cs','tests\AccessCheck.cs','tests\WatchWindowCheck.cs')
    & $compiler @argsList
    if($LASTEXITCODE){throw '授权测试编译失败'}
    # 先验证编译出的宿主没有真实通知或系统音入口，再启动隔离窗口。
    $meta=[Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes($exe))
    if(!$meta.Contains('SimulatedChimes') -or $meta -match 'ShowBalloonTip|SystemSounds|MessageBeep|PlaySound|ToastNotificationManager'){
        throw '隔离测试程序仍可触发实际桌面通知，拒绝启动'
    }
    Write-Output 'PASS 隔离宿主静音检查'
    $p=Start-Process -FilePath $exe -WindowStyle Hidden -WorkingDirectory $fixture -PassThru
    if(!$p.WaitForExit(95000)){throw '授权测试超时'}
    if($p.ExitCode){throw "授权测试未通过 $root/access.log"}
    Get-Content -LiteralPath "$root/access.log" -Tail 1
}finally{
    $env:TEMP=$priorTemp
    $env:TMP=$priorTmp
    Pop-Location
}
