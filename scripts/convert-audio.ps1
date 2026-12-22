# Converts all WAV files under public/audio/** to MP3 (128kbps, universal browser support)
# Leaves source WAVs in place; Vite build automatically strips *.wav from dist/audio.
# Requires ffmpeg on PATH (e.g. `winget install Gyan.FFmpeg`).

$ffmpeg = Get-Command ffmpeg -ErrorAction SilentlyContinue
if (-not $ffmpeg) {
    Write-Host "ffmpeg not found. Install with: winget install Gyan.FFmpeg" -ForegroundColor Yellow
    exit 1
}

$wavs = Get-ChildItem -Path "public\audio" -Recurse -Filter "*.wav" -File -ErrorAction SilentlyContinue
if (-not $wavs) {
    Write-Host "No .wav files found in public\audio."
    exit 0
}

foreach ($wav in $wavs) {
    $mp3 = [System.IO.Path]::ChangeExtension($wav.FullName, ".mp3")
    Write-Host "Converting $($wav.FullName) -> $mp3"
    & $ffmpeg.Source -y -i $wav.FullName -codec:a libmp3lame -qscale:a 4 $mp3 | Out-Null
}
Write-Host "Done! Converted $($wavs.Count) file(s). Click 'Reload Sounds' in the Sound panel (F5)."
