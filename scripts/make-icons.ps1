# Draws the app icon, Android adaptive/monochrome layers, splash image and favicon
# from the dome character's geometry (same numbers as src/components/dome.tsx).
# Run from the project root:  pwsh scripts/make-icons.ps1
Add-Type -AssemblyName System.Drawing
$ErrorActionPreference = 'Stop'
$out = Join-Path $PSScriptRoot '..\assets\images'

$ColBg      = [System.Drawing.ColorTranslator]::FromHtml('#2E2B28')
$ColTile    = [System.Drawing.ColorTranslator]::FromHtml('#33312E')
$ColBlue    = [System.Drawing.ColorTranslator]::FromHtml('#8EA4BA')
$ColInk     = [System.Drawing.ColorTranslator]::FromHtml('#1E1D1B')
$ColRim     = [System.Drawing.ColorTranslator]::FromHtml('#CFCAC2')
$ColPink    = [System.Drawing.ColorTranslator]::FromHtml('#FF8FCF')
$ColWhite   = [System.Drawing.Color]::White
$ColClear   = [System.Drawing.Color]::Transparent

function New-Canvas([int]$w, [int]$h) {
  $bmp = New-Object System.Drawing.Bitmap $w, $h, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.PixelOffsetMode = 'HighQuality'
  $g.CompositingQuality = 'HighQuality'
  $g.Clear($ColClear)
  return @($bmp, $g)
}

# Dome units -> pixels.
function P([double]$x, [double]$y) { [System.Drawing.PointF]::new($script:ox + $x * $script:s, $script:oy + $y * $script:s) }

# Quadratic Bezier (as in the SVG) to the cubic one GDI+ draws.
function Add-Quad($path, $p0, $c, $p1) {
  $c1 = [System.Drawing.PointF]::new($p0.X + 2 / 3 * ($c.X - $p0.X), $p0.Y + 2 / 3 * ($c.Y - $p0.Y))
  $c2 = [System.Drawing.PointF]::new($p1.X + 2 / 3 * ($c.X - $p1.X), $p1.Y + 2 / 3 * ($c.Y - $p1.Y))
  $path.AddBezier($p0, $c1, $c2, $p1)
}

function Band-Path {
  # M72 6 Q100 -4 128 6 L126 -10 Q100 -18 74 -10 Z
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  Add-Quad $p (P 72 6) (P 100 -4) (P 128 6)
  $p.AddLine((P 128 6), (P 126 -10))
  Add-Quad $p (P 126 -10) (P 100 -18) (P 74 -10)
  $p.CloseFigure()
  return $p
}

function Board-Path {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $p.AddPolygon([System.Drawing.PointF[]]@((P 100 -34), (P 150 -18), (P 100 -2), (P 50 -18)))
  return $p
}

function Dome-Path([double]$bottom) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $tl = P 0 0
  $p.AddLine((P 0 $bottom), (P 0 100))
  $p.AddArc($tl.X, $tl.Y, 200 * $script:s, 200 * $script:s, 180, 180)
  $p.AddLine((P 200 100), (P 200 $bottom))
  $p.CloseFigure()
  return $p
}

function Pen-For($color, [double]$units) {
  $pen = New-Object System.Drawing.Pen $color, ([single]($units * $script:s))
  $pen.LineJoin = 'Round'
  $pen.StartCap = 'Round'
  $pen.EndCap = 'Round'
  return $pen
}

function Circle($g, $brush, [double]$cx, [double]$cy, [double]$r) {
  $c = P ($cx - $r) ($cy - $r)
  $g.FillEllipse($brush, $c.X, $c.Y, 2 * $r * $script:s, 2 * $r * $script:s)
}

# The character with a graduation cap; $bottom = how far the body reaches down (dome units).
function Draw-Character($g, [double]$bottom, [switch]$Mono) {
  $band = Band-Path; $board = Board-Path
  if ($Mono) {
    $fill = New-Object System.Drawing.SolidBrush $ColWhite
    $g.FillPath($fill, (Dome-Path $bottom))
    $g.FillPath($fill, $band); $g.FillPath($fill, $board); $g.DrawPath((Pen-For $ColWhite 3), $board)
    # Pupils cut out of the silhouette.
    $g.CompositingMode = 'SourceCopy'
    $hole = New-Object System.Drawing.SolidBrush $ColClear
    Circle $g $hole 78 63 9; Circle $g $hole 122 63 9
    $g.CompositingMode = 'SourceOver'
    return
  }
  # Light rim around the cap, drawn first so the dome covers it where the cap sits on the blue.
  $rim = Pen-For $ColRim 8
  $rimFill = New-Object System.Drawing.SolidBrush $ColRim
  $g.FillPath($rimFill, $band); $g.DrawPath($rim, $band)
  $g.FillPath($rimFill, $board); $g.DrawPath($rim, $board)

  $g.FillPath((New-Object System.Drawing.SolidBrush $ColBlue), (Dome-Path $bottom))

  $white = New-Object System.Drawing.SolidBrush $ColWhite
  $ink = New-Object System.Drawing.SolidBrush $ColInk
  Circle $g $white 78 62 13; Circle $g $white 122 62 13
  Circle $g $ink 78 64 7.2; Circle $g $ink 122 64 7.2

  $g.FillPath($ink, $band)
  $g.FillPath($ink, $board); $g.DrawPath((Pen-For $ColInk 3), $board)

  $pink = New-Object System.Drawing.SolidBrush $ColPink
  Circle $g $pink 100 -18 3
  $tassel = New-Object System.Drawing.Drawing2D.GraphicsPath
  Add-Quad $tassel (P 100 -18) (P 128 -14) (P 140 -6)
  $tassel.AddLine((P 140 -6), (P 140 14))
  $g.DrawPath((Pen-For $ColPink 3), $tassel)
  $r = P 135 12
  $rect = New-Object System.Drawing.Drawing2D.GraphicsPath
  $rect.AddRectangle([System.Drawing.RectangleF]::new($r.X, $r.Y, 10 * $script:s, 14 * $script:s))
  $g.FillPath($pink, $rect)
}

# Layout: dome ~56% of the canvas wide, cap top at 23%, body running off the bottom edge.
function Set-Layout([int]$size, [double]$domeShare = 0.56, [double]$capTop = 0.23) {
  $script:s = $domeShare * $size / 200
  $script:ox = ($size - 200 * $script:s) / 2
  $script:oy = $capTop * $size + 38 * $script:s
}

function Save($bmp, $name) { $bmp.Save((Join-Path $out $name), [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose() }

# Android adaptive icon: foreground (character), background (solid), monochrome (themed icons).
# Launchers show the middle 72/108 of the layer, so the character sits well inside it.
$bmp, $g = New-Canvas 1024 1024; Set-Layout 1024 0.46 0.27
Draw-Character $g 260; $g.Dispose(); Save $bmp 'android-icon-foreground.png'

$bmp, $g = New-Canvas 1024 1024; $g.Clear($ColBg); $g.Dispose(); Save $bmp 'android-icon-background.png'

$bmp, $g = New-Canvas 1024 1024; Set-Layout 1024 0.46 0.27
Draw-Character $g 260 -Mono; $g.Dispose(); Save $bmp 'android-icon-monochrome.png'

# Full square icon (web, legacy launchers): background + character, a little larger.
$bmp, $g = New-Canvas 1024 1024; $g.Clear($ColBg); Set-Layout 1024 0.62 0.2
Draw-Character $g 260; $g.Dispose()
$icon = $bmp
$icon.Save((Join-Path $out 'icon.png'), [System.Drawing.Imaging.ImageFormat]::Png)

# Favicon: the square icon scaled down.
$fav = New-Object System.Drawing.Bitmap 48, 48
$fg = [System.Drawing.Graphics]::FromImage($fav); $fg.InterpolationMode = 'HighQualityBicubic'
$fg.DrawImage($icon, 0, 0, 48, 48); $fg.Dispose(); $icon.Dispose(); Save $fav 'favicon.png'

# Splash: a rounded tile so the dome's flat base stands on an edge instead of floating.
$size = 512
$bmp, $g = New-Canvas $size $size
$tile = New-Object System.Drawing.Drawing2D.GraphicsPath
$rad = 120; $d = 2 * $rad
$tile.AddArc(0, 0, $d, $d, 180, 90); $tile.AddArc($size - $d, 0, $d, $d, 270, 90)
$tile.AddArc($size - $d, $size - $d, $d, $d, 0, 90); $tile.AddArc(0, $size - $d, $d, $d, 90, 90); $tile.CloseFigure()
$g.FillPath((New-Object System.Drawing.SolidBrush $ColTile), $tile)
$g.SetClip($tile)
Set-Layout $size 0.62 0.2
Draw-Character $g 260
$g.Dispose(); Save $bmp 'splash-icon.png'

Get-ChildItem $out -Filter *.png | ForEach-Object { '{0,-30} {1,7:N0} bytes' -f $_.Name, $_.Length }
