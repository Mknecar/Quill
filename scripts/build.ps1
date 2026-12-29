#requires -Version 7.0
#requires -PSEdition Core
param([string]$SdkPackage,[switch]$WebOnly,[switch]$AppOnly)
$ErrorActionPreference='Stop'
$project=Split-Path -Parent $PSScriptRoot
$build=Join-Path $project 'build'
$dist=Join-Path $project 'dist'
$version=(Get-Content -LiteralPath (Join-Path $project 'package.json') -Raw|ConvertFrom-Json).version
if($version -notmatch '^\d+\.\d+\.\d+$'){throw '请使用数字版本号'}
$previousTemp=$env:TEMP
$previousTmp=$env:TMP
function Invoke-Compiler([string[]]$Parameters){
    & $compiler @common @Parameters
    if($LASTEXITCODE){throw "C# 编译失败 $LASTEXITCODE"}
}
function Expand-VerifiedSdk([string]$Source,[string]$Target){
    $expected='CE932A5FC2E49A050839434EEC3D31F8FF0B7CB8E2FFCC79CB541B256F4B1F2B'
    if((Get-FileHash -LiteralPath $Source -Algorithm SHA256).Hash -ne $expected){throw 'Microsoft.Web.WebView2 包的 SHA256 校验失败'}
    $sdk=[IO.Compression.ZipFile]::OpenRead($Source)
    try{
        foreach($entry in @('lib/net462/Microsoft.Web.WebView2.Core.dll','lib/net462/Microsoft.Web.WebView2.WinForms.dll','runtimes/win-x64/native/WebView2Loader.dll','LICENSE.txt')){
            $file=if($entry -eq 'LICENSE.txt'){'WebView2-LICENSE.txt'}else{[IO.Path]::GetFileName($entry)}
            [IO.Compression.ZipFileExtensions]::ExtractToFile($sdk.GetEntry($entry),(Join-Path $Target $file),$false)
        }
    }finally{$sdk.Dispose()}
}
Push-Location -LiteralPath $project
try{
    foreach($dir in $build,$dist){
        if([IO.Directory]::Exists($dir) -and ((Get-Item -LiteralPath $dir -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw '构建目录不能为链接'}
        [IO.Directory]::CreateDirectory($dir)|Out-Null
    }
    $env:TEMP=$env:TMP=$build
    node 'scripts/bundle.cjs'
    if($LASTEXITCODE){throw '构建单页失败'}
    Copy-Item -LiteralPath "$build/index.html" -Destination "$dist/Quill-$version-Offline.html"
    if($WebOnly){return}
    if(!$IsWindows -or ![Environment]::Is64BitOperatingSystem){throw '安装包构建需要 64 位 Windows'}
    $compiler=Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    if(!$SdkPackage){
        $SdkPackage=Join-Path $build 'Microsoft.Web.WebView2.1.0.4402.50.nupkg'
        if(!(Test-Path -LiteralPath $SdkPackage)){
            Invoke-WebRequest 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.4402.50/microsoft.web.webview2.1.0.4402.50.nupkg' -OutFile $SdkPackage -TimeoutSec 150
        }
    }else{$SdkPackage=(Resolve-Path -LiteralPath $SdkPackage).Path}
    $run=Join-Path $build ('win-'+[Guid]::NewGuid().ToString('N'))
    $payload=Join-Path $run 'payload'
    [IO.Directory]::CreateDirectory("$payload/app")|Out-Null
    Expand-VerifiedSdk $SdkPackage $payload
    Copy-Item -LiteralPath 'LICENSE' -Destination "$payload/LICENSE.txt"
    Copy-Item -LiteralPath "$build/ThirdParty-LICENSES.txt" -Destination "$payload/ThirdParty-LICENSES.txt"
    Copy-Item -LiteralPath 'native\guide.txt' -Destination "$payload/guide.txt"
    Copy-Item -LiteralPath "$build/index.html" -Destination "$payload/app/index.html"
    $common=@('/nologo','/utf8output','/target:winexe','/platform:x64','/optimize+','/codepage:65001','/win32icon:native\mark.ico','/win32manifest:native\app.manifest','/r:System.Windows.Forms.dll','/r:System.Drawing.dll','/r:System.Core.dll')
    Invoke-Compiler @("/out:$payload/Quill.exe","/r:$payload/Microsoft.Web.WebView2.Core.dll","/r:$payload/Microsoft.Web.WebView2.WinForms.dll","/resource:$build/reader.js,reader.js","/resource:$build/watch.js,watch.js","/resource:$build/headers.json,headers.json",'native\common.cs','native\Host.cs','/r:System.Web.Extensions.dll','native\Locations.cs','native\Updates.cs','/r:System.Net.Http.dll','/r:System.Runtime.Serialization.dll','native\Access.cs','native\Radar.cs','native\WatchWindow.cs','native\School.cs')
    $zip="$run/payload.zip"
    [IO.Compression.ZipFile]::CreateFromDirectory($payload,$zip,[IO.Compression.CompressionLevel]::Optimal,$false)
    Copy-Item -LiteralPath $zip -Destination "$dist/Quill-$version-Portable-x64.zip"
    Write-Output "桌面程序已生成  $payload"
    if($AppOnly){return}
    $hash=(Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
    [IO.File]::WriteAllText("$run/digest.txt",$hash)
    Invoke-Compiler @("/out:$run/Setup.exe",'/r:System.IO.Compression.dll','/r:System.IO.Compression.FileSystem.dll','/r:Microsoft.CSharp.dll','/resource:native\mark.ico,mark.ico',"/resource:$zip,payload.zip","/resource:$run/digest.txt,digest.txt",'native\common.cs','native\Install.cs','native\Locations.cs','native\Setup.cs')
    Copy-Item -LiteralPath "$run/Setup.exe" -Destination "$dist/Quill-$version-Setup-x64.exe"
    Get-ChildItem -LiteralPath $dist -File|Select-Object Name,Length
}finally{
    $env:TEMP=$previousTemp
    $env:TMP=$previousTmp
    Pop-Location
}
