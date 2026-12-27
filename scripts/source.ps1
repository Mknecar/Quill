#requires -Version 7.0
#requires -PSEdition Core
$ErrorActionPreference='Stop'
$project=Split-Path -Parent $PSScriptRoot
$files=@(
    '.gitattributes'
    '.gitignore'
    'README.md'
    'LICENSE'
    'SECURITY.md'
    'THIRD_PARTY_NOTICES.md'
    'package.json'
    'docs/welcome.png'
    'docs/example.png'
    'docs/quickstart.md'
    'docs/release.md'
    'docs/methods.md'
    'native/app.manifest'
    'native/common.cs'
    'native/guide.txt'
    'native/Host.cs'
    'native/Updates.cs'
    'tests/UpdateCheck.cs'
    'native/Install.cs'
    'native/Locations.cs'
    'native/School.cs'
    'native/Radar.cs'
    'native/WatchWindow.cs'
    'native/watch.js'
    'tests/WatchCheck.cs'
    'tests/watch-link.test.cjs'
    'tests/watch-ui.cjs'
    'tests/watch-browser.cjs'
    'native/Access.cs'
    'vendor/papaparse.min.js'
    'vendor/papaparse-LICENSE.txt'
    'vendor/fuse.basic.min.cjs'
    'vendor/fuse.js-LICENSE.txt'
    'web/adapter.js'
    'web/rules.js'
    'native/Setup.cs'
    'native/mark.ico'
    'native/read.js'
    'web/app.css'
    'web/app.js'
    'web/art.js'
    'web/demo.js'
    'web/engine.js'
    'web/forecast.js'
    'web/import.js'
    'web/radar.js'
    'web/radar-ui.js'
    'tests/radar.test.cjs'
    'tests/radar-ui.cjs'
    'web/index.html'
    'web/mark.svg'
    'web/model.js'
    'web/workbook.js'
    'scripts/build.ps1'
    'scripts/bundle.cjs'
    'scripts/verify.ps1'
    'scripts/source.ps1'
    'tests/planner.test.cjs'
    'tests/ui.cjs'
    'tests/AccessCheck.cs'
    'tests/WatchWindowCheck.cs'
    'tests/schools.test.cjs'
    'tests/school-ui.cjs'
    'scripts/check-access.ps1'
    'web/school-ui.js'
    'docs/school.png'
)
$dist=Join-Path $project 'dist'
[IO.Directory]::CreateDirectory($dist)|Out-Null
if((Get-Item -LiteralPath $dist -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw '输出目录不能是链接'}
$version=(Get-Content -LiteralPath (Join-Path $project 'package.json') -Raw|ConvertFrom-Json).version
if($version -notmatch '^\d+\.\d+\.\d+$'){throw '请使用数字版本号'}
$name="Quill-$version-Source.zip"
$tmp=Join-Path $dist ([Guid]::NewGuid().ToString('N')+'.zip')
$zip=[IO.Compression.ZipFile]::Open($tmp,[IO.Compression.ZipArchiveMode]::Create)
try{
    foreach($file in $files){
        $source=$project
        foreach($part in ($file -split '/')){
            $source=Join-Path $source $part
            if((Get-Item -LiteralPath $source -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw "不打包链接 $file"}
        }
        if(![IO.File]::Exists($source)){throw "缺少文件 $file"}
        $entry=$zip.CreateEntry("quill-course-planner-$version/$file",[IO.Compression.CompressionLevel]::Optimal)
        $entry.LastWriteTime=[DateTimeOffset]::new(2000,1,1,0,0,0,[TimeSpan]::Zero)
        $stream=$entry.Open()
        try{
            if($file.StartsWith('vendor/') -or $file -match '\.(png|ico)$'){$bytes=[IO.File]::ReadAllBytes($source)}
            else{
                $s=[IO.File]::ReadAllText($source).Replace([string][char]13,'')
                if($s -match '(?i)[A-Z]:\\Users\\|-----BEGIN [A-Z ]*PRIVATE KEY-----|github_pat_[a-z0-9_]{20,}|gh[pousr]_[a-z0-9]{30,}|sk-[a-z0-9_-]{24,}'){throw "疑似本机路径或凭据 $file"}
                $bytes=[Text.Encoding]::UTF8.GetBytes($s)
            }
            $stream.Write($bytes,0,$bytes.Length)
        }finally{$stream.Dispose()}
    }
}finally{$zip.Dispose()}
$target=Join-Path $dist $name
if((Test-Path -LiteralPath $target) -and ((Get-Item -LiteralPath $target -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw '目标文件不能是链接'}
[IO.File]::Move($tmp,$target,$true)
Get-FileHash -LiteralPath $target -Algorithm SHA256
