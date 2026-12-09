param([switch]$Promote)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$archive=Join-Path $root '_Archive-624700b7'
[IO.Directory]::CreateDirectory($archive) | Out-Null
if((Resolve-Path -LiteralPath $archive).Path -ne $archive -or ((Get-Item -LiteralPath $archive).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Archive path is not a direct workspace directory'}
function Move-Checked([string]$relative,[string]$destination) {
 $expected=Join-Path $root $relative
 if(-not(Test-Path -LiteralPath $expected)){return}
 $item=Get-Item -LiteralPath $expected -Force
 if((Resolve-Path -LiteralPath $expected).Path -ne $expected -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw "Unexpected path: $expected"}
 if(-not $destination.StartsWith($archive+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)){throw "Unexpected archive destination: $destination"}
 if(Test-Path -LiteralPath $destination){throw "Archive destination exists: $destination"}
 Move-Item -LiteralPath $expected -Destination $destination -ErrorAction Stop
}
$previous=@('624700b7-ear-rebuild','624700b7-final-v3','624700b7-refined','624700b7-v2','624700b7-v3','624700b7-v3-release','624700b7-v3-small-ear','624700b7-v4','Character','Character-624700b7','Character-624700b7-v2','Delivery','FinalCharacter','Polished','Refined','Previews','Character.glb','Character-Rig.md','build-character.py','build-624700b7.py','build-624700b7-v2.py','build-624700b7-v3.py','build-624700b7-v4.py','verify-blender.py','verify-deformation.py')
foreach($name in $previous){Move-Checked $name (Join-Path $archive $name)}
if($Promote){
 $package=Join-Path $root '624700b7-animations'
 $new=Join-Path $package '624700b7-female-swim-fixed.glb'
 $active=Join-Path $package '624700b7-female-animations.glb'
 if(-not(Test-Path -LiteralPath $new)){throw 'Verified replacement is missing'}
 $item=Get-Item -LiteralPath $new
 if((Resolve-Path -LiteralPath $package).Path -ne $package -or (Resolve-Path -LiteralPath $new).Path -ne $new -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Unexpected replacement path'}
 Move-Checked '624700b7-animations\624700b7-female-animations.glb' (Join-Path $archive '624700b7-female-before-swim-fix.glb')
 Move-Item -LiteralPath $new -Destination $active -ErrorAction Stop
}
Get-ChildItem -LiteralPath $archive -Recurse -File -Filter '*.glb' | ForEach-Object {
 $file=$_.FullName
 if(-not $file.StartsWith($archive+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase) -or ($_.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw "Unexpected archived file $file"}
 Rename-Item -LiteralPath $file -NewName ($_.Name+'.bak') -ErrorAction Stop
}

