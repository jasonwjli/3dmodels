param([string]$Root)
Add-Type -AssemblyName System.Drawing
$img=[Drawing.Bitmap]::new(1080,861)
$g=[Drawing.Graphics]::FromImage($img)
$g.Clear([Drawing.Color]::FromArgb(245,246,249))
$f=[Drawing.Font]::new('Arial',12)
$props=@('Pistol','Rifle','MP5','MK4');$poses=@('Standing','Kneeling','Prone')
for($r=0;$r -lt 3;$r++){
 for($c=0;$c -lt 4;$c++){
  $name=$props[$c]+'-'+$poses[$r]
  $tile=[Drawing.Image]::FromFile((Join-Path $Root "Previews/Prop-$name-Fire.png"))
  $x=$c*270;$y=$r*287
  $g.DrawImage($tile,$x,$y,270,263)
  $g.DrawString(($props[$c]+' / '+$poses[$r]),$f,[Drawing.Brushes]::Black,[single]($x+10),[single]($y+265))
  $tile.Dispose()
 }
}
$g.Dispose();$f.Dispose()
$img.Save((Join-Path $Root 'Prop-animation-previews.png'),[Drawing.Imaging.ImageFormat]::Png)
$img.Dispose()
