#requires -Version 7.0
#requires -PSEdition Core
param([Parameter(Mandatory=$true)][string]$TestPath)
$ErrorActionPreference='Stop'
$project=Split-Path -Parent $PSScriptRoot
$priorTemp=$env:TEMP
$priorTmp=$env:TMP
Push-Location -LiteralPath $project
try{
    $root=(Resolve-Path -LiteralPath $TestPath).Path
    $env:TEMP=$env:TMP=$root
    $archive=Join-Path $project 'dist/Quill-1.4.1-Portable-x64.zip'
    $fixture=Join-Path $root ('access-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
    [IO.Compression.ZipFile]::ExtractToDirectory($archive,$fixture)
    $compiler=Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    $exe=Join-Path $fixture 'AccessCheck.exe'
    $argsList=@('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001','/utf8output','/win32icon:native\mark.ico','/win32manifest:native\app.manifest','/r:System.Windows.Forms.dll','/r:System.Drawing.dll','/r:System.Core.dll',"/out:$exe","/r:$fixture/Microsoft.Web.WebView2.Core.dll","/r:$fixture/Microsoft.Web.WebView2.WinForms.dll","/resource:$project/build/reader.js,reader.js",'native\common.cs','native\Access.cs','native\School.cs','tests\AccessCheck.cs')
    & $compiler @argsList
    if($LASTEXITCODE){throw '授权测试编译失败'}
    $p=Start-Process -FilePath $exe -WindowStyle Hidden -WorkingDirectory $fixture -PassThru
    if(!$p.WaitForExit(25000)){throw '授权测试超时'}
    if($p.ExitCode){throw "授权测试未通过 $root/access.log"}
    Get-Content -LiteralPath "$root/access.log" -Tail 1
}finally{
    $env:TEMP=$priorTemp
    $env:TMP=$priorTmp
    Pop-Location
}
