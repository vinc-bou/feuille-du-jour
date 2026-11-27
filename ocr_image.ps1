# Lecture du texte d'une image avec la reconnaissance intégrée à Windows (hors ligne, gratuit).
# Usage : powershell -File ocr_image.ps1 chemin\image.jpg   -> texte sur la sortie (UTF-8)
param([string]$Path)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, [Type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); $task.Wait(-1) | Out-Null; $task.Result }
$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync((Resolve-Path $Path).Path)) ([Windows.Storage.StorageFile])
$stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bmp = Await ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$lang = [Windows.Globalization.Language, Windows.Foundation, ContentType = WindowsRuntime]::new('fr-FR')
$eng = if ([Windows.Media.Ocr.OcrEngine]::IsLanguageSupported($lang)) { [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang) } else { [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
$res = Await ($eng.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
# Windows lit parfois la colonne des cotes après toutes les sélections.
# Ne rattacher une cote isolée que si un seul marché est aligné à sa gauche.
$rows = @(foreach ($line in $res.Lines) {
    $box = @($line.Words[0].BoundingRect)[0]
    [pscustomobject]@{ Text=$line.Text; X=[double]$box.X; Y=([double]$box.Y + ([double]$box.Height / 2)); H=[double]$box.Height; Odd='' }
})
foreach ($price in $rows) {
    if ($price.Text -notmatch '^\d+[.,]\d{2,3}$') { continue }
    $market = @($rows | Where-Object {
        $_.Text -match 'handicap|total de buts' -and $_.X -lt $price.X -and
        [Math]::Abs($_.Y-$price.Y) -lt [Math]::Max($_.H,$price.H)*0.75
    })
    if ($market.Count -eq 1 -and !$market[0].Odd) {
        $market[0].Odd = ' @' + $price.Text
        $price.Text = ''
    }
}
($rows | Where-Object Text | ForEach-Object { $_.Text + $_.Odd }) -join "`n"
