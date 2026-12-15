#!/usr/bin/env bash
# Renders PROOFCORE's film, product loop and share banners. Usage: see README.md.
#   render.sh stills <film|visite> <frame,frame,...>   a few frames, to look at
#   render.sh banners | loop | film | all              the files served by the site
set -euo pipefail
cd "$(dirname "$0")/.."

SITE=../../apps/web/public
LOG=--log=error

prepare() {
  npx remotion browser ensure $LOG
  mkdir -p public/fonts out "$SITE/film" "$SITE/og"
  cp "$SITE"/fonts/archivo-latin-{e3a28eade21a,ext-5717f3705966}.woff2 \
    "$SITE"/fonts/instrument-sans-latin-{2ee17598a98d,ext-c4fcfea41f2c}.woff2 \
    "$SITE"/fonts/funnel-display-latin-{c7d6c1438efb,ext-34b6b437e77c}.woff2 \
    "$SITE"/fonts/martian-mono-latin-d0be3a78a854.woff2 public/fonts/
  npx remotion bundle src/index.ts --out-dir out/bundle $LOG >/dev/null
}

still() { # composition, output name, [locale]
  npx remotion still out/bundle "$1" "$SITE/og/$2.jpg" --image-format=jpeg --jpeg-quality=88 \
    --props="{\"locale\":\"${3:-fr}\"}" $LOG
}

banners() {
  for page in default product pricing; do
    still "og-$page" "$page-fr" fr
    still "og-$page" "$page-en" en
  done
  local format name
  for format in linkedin:linkedin-1584x396 x:x-1500x500 square:square-1080 story:story-1080x1920 company:linkedin-page-1128x191; do
    name=${format#*:}
    still "${format%%:*}" "$name" fr
    still "${format%%:*}" "$name-en" en
  done
}

master() { # composition, [locale], [output name]: near-lossless, one tab, so that 8 GB of memory is enough
  npx remotion render out/bundle "$1" "out/${3:-$1}.mp4" --props="{\"locale\":\"${2:-fr}\"}" --codec=h264 --crf=12 --muted --color-space=bt709 \
    --image-format=jpeg --jpeg-quality=95 --concurrency=2 $LOG
}

encode() { # composition, output name, h264 crf, vp9 crf, poster frame, [locale], [master name]
  # The film has a sound, the silent loop has none.
  local aac=(-an) opus=(-an)
  if [ "$1" = film ]; then
    python3 scripts/sound.py out/film.wav
    aac=(-i out/film.wav -map 0:v -map 1:a -c:a aac -b:a 160k -shortest)
    opus=(-i out/film.wav -map 0:v -map 1:a -c:a libopus -b:a 112k -shortest)
  fi
  local tags="-color_primaries bt709 -color_trc bt709 -colorspace bt709"
  ffmpeg -v error -y -i "out/${7:-$1}.mp4" "${aac[@]}" -c:v libx264 -preset slower -crf "$3" -pix_fmt yuv420p \
    $tags -movflags +faststart "$SITE/film/$2.mp4"
  ffmpeg -v error -y -i "out/${7:-$1}.mp4" "${opus[@]}" -c:v libvpx-vp9 -b:v 0 -crf "$4" -row-mt 1 -threads 4 -cpu-used 2 \
    $tags "$SITE/film/$2.webm"
  npx remotion still out/bundle "$1" "$SITE/film/$2.jpg" --props="{\"locale\":\"${6:-fr}\"}" --frame="$5" --image-format=jpeg --jpeg-quality=84 $LOG
}

film() {
  master film fr
  encode film proofcore-fr 21 33 2790 fr
  master film en film-en
  encode film proofcore-en 21 33 2790 en film-en
}

prepare
case "${1:-all}" in
  stills)
    rm -rf out/stills
    npx remotion render out/bundle "$2" out/stills --frames="$3" --image-format=jpeg --concurrency=1 \
      --image-sequence-pattern='[frame].[ext]' $LOG
    ;;
  banners | film) "$1" ;;
  all) banners; film ;;
  *) echo "stills | banners | film | all" >&2; exit 2 ;;
esac
