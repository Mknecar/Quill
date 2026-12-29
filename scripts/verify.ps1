#requires -Version 7.0
#requires -PSEdition Core
param([switch]$Browser,[switch]$WebOnly,[string]$SdkPackage)
$ErrorActionPreference='Stop'
$project=Split-Path -Parent $PSScriptRoot
$version=(Get-Content -LiteralPath (Join-Path $project 'package.json') -Raw|ConvertFrom-Json).version
if($version -notmatch '^\d+\.\d+\.\d+$'){throw '请使用数字版本号'}
$previousTemp=$env:TEMP
$previousTmp=$env:TMP
Push-Location -LiteralPath $project
try{
    node --test --test-reporter=spec tests/planner.test.cjs tests/schools.test.cjs tests/radar.test.cjs tests/watch-link.test.cjs
    if($LASTEXITCODE){throw '计算与导入测试失败'}
    & "$PSScriptRoot/build.ps1" -WebOnly:$WebOnly -SdkPackage $SdkPackage
    $testPath=Join-Path $project ('build/qa-'+[Guid]::NewGuid().ToString('N').Substring(0,12))
    [IO.Directory]::CreateDirectory($testPath)|Out-Null
    $env:TEMP=$env:TMP=$testPath
    if($Browser){
        node tests/ui.cjs "dist/Quill-$version-Offline.html"
        if($LASTEXITCODE){throw '浏览器交互测试失败'}
        node tests/school-ui.cjs "dist/Quill-$version-Offline.html"
        if($LASTEXITCODE){throw '跨校导入与规则界面测试失败'}
        node tests/radar-ui.cjs "dist/Quill-$version-Offline.html"
        if($LASTEXITCODE){throw '雷达交互测试失败'}
        node tests/watch-ui.cjs "dist/Quill-$version-Offline.html"
        if($LASTEXITCODE){throw '关注班次界面测试失败'}
        node tests/watch-browser.cjs
        if($LASTEXITCODE){throw '教务页跟随测试失败'}
    }
    if(!$WebOnly){
        $check=Join-Path $testPath 'UpdateCheck.exe'
        $compiler=Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
        & $compiler /nologo /utf8output /codepage:65001 /platform:x64 "/out:$check" /r:System.Net.Http.dll /r:System.Runtime.Serialization.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll native\common.cs native\Updates.cs tests\UpdateCheck.cs
        if($LASTEXITCODE){throw '更新测试编译失败'}
        & $check
        if($LASTEXITCODE){throw '更新校验测试失败'}
        $watchCheck=Join-Path $testPath 'WatchCheck.exe'
        & $compiler /nologo /utf8output /codepage:65001 /platform:x64 "/out:$watchCheck" /r:System.Web.Extensions.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll "/resource:$project/build/headers.json,headers.json" native\common.cs native\Radar.cs tests\WatchCheck.cs
        if($LASTEXITCODE){throw '关注列表核对程序编译失败'}
        & $watchCheck
        if($LASTEXITCODE){throw '关注列表核对失败'}
        & "$PSScriptRoot/check-access.ps1" -TestPath $testPath
        $setup=Join-Path $project "dist/Quill-$version-Setup-x64.exe"
        $proc=Start-Process -FilePath $setup -ArgumentList '--self-test' -WorkingDirectory (Split-Path $setup) -WindowStyle Hidden -PassThru
        if(!$proc.WaitForExit(85000)){throw '安装包自检超时'}
        if($proc.ExitCode -ne 0){throw "安装包自检未通过，代码 $($proc.ExitCode)。详见 $testPath"}
        $receipt=Get-ChildItem -LiteralPath $testPath -Filter 'passed.txt' -Recurse -File
        if(!$receipt){throw '缺少自检结果'}
        Write-Output '已在临时目录检查安装、桌面应用、快捷方式、升级、文件占用和卸载。未写入真实卸载注册表。'
    }
    & "$PSScriptRoot/source.ps1"|Out-Null
    Get-ChildItem -LiteralPath 'dist' -File | Get-FileHash -Algorithm SHA256 | ForEach-Object {"$($_.Hash)  $(Split-Path $_.Path -Leaf)"}
}finally{
    $env:TEMP=$previousTemp
    $env:TMP=$previousTmp
    Pop-Location
}
