#!/usr/bin/env bash
# A throwaway Plex Media Server for developing the plugin against the real thing.
#
#   dev/plex-up.sh          start it (http://127.0.0.1:32401); prints what the live tests need
#   dev/plex-up.sh down     stop it and delete everything it kept
#
# Needs Docker and ffmpeg. The server belongs to no account ("unclaimed") and lets this machine in without a token:
# never put it on a network. The library is generated: test patterns named after public-domain titles, so the server
# finds real posters and descriptions for them. Everything lives in dev/.plex, which git ignores.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$HERE/.plex"
NAME="frameplayer-plex-dev"
PORT="${PLEX_PORT:-32401}"
BASE="http://127.0.0.1:$PORT"

if [[ "${1:-}" == "down" ]]; then
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  rm -rf "$ROOT"
  echo "removed"
  exit 0
fi

mkdir -p "$ROOT/config" "$ROOT/transcode" "$ROOT/media/movies" "$ROOT/media/shows"

# clip <file> <seconds> <size> <video codec> <label>: a test pattern with two soundtracks, subtitles inside, chapters.
clip() {
  local out="$1" secs="$2" size="$3" codec="$4" label="$5"
  [[ -f "$out" ]] && return
  mkdir -p "$(dirname "$out")"
  local meta sub
  meta="$(mktemp)"; sub="$(mktemp).srt"
  {
    echo ";FFMETADATA1"
    local third=$((secs * 1000 / 3))
    for i in 0 1 2; do
      printf '[CHAPTER]\nTIMEBASE=1/1000\nSTART=%d\nEND=%d\ntitle=Part %d\n' $((i * third)) $(((i + 1) * third)) $((i + 1))
    done
  } >"$meta"
  : >"$sub"
  for i in $(seq 0 $((secs / 10 - 1))); do
    printf '%d\n00:%02d:%02d,000 --> 00:%02d:%02d,000\n%s: line %d\n\n' $((i + 1)) $((i * 10 / 60)) $((i * 10 % 60)) $(((i * 10 + 8) / 60)) $(((i * 10 + 8) % 60)) "$label" $((i + 1)) >>"$sub"
  done
  ffmpeg -loglevel error -y \
    -f lavfi -i "testsrc2=size=$size:rate=24:duration=$secs" \
    -f lavfi -i "sine=frequency=440:duration=$secs" \
    -f lavfi -i "sine=frequency=660:duration=$secs" \
    -i "$sub" -i "$meta" \
    -map 0:v -map 1:a -map 2:a -map 3:s -map_metadata 4 \
    -c:v "$codec" -preset ultrafast -pix_fmt yuv420p -g 48 -c:a aac -b:a 96k -c:s srt \
    -metadata:s:a:0 language=eng -metadata:s:a:0 title="English" \
    -metadata:s:a:1 language=rus -metadata:s:a:1 title="Russian" \
    -metadata:s:s:0 language=eng \
    "$out"
  rm -f "$meta" "$sub"
}

# Subtitle files beside a film, which the server offers as external ones.
beside() {
  local film="$1"
  for lang in en ru; do
    printf '1\n00:00:01,000 --> 00:00:09,000\nExternal %s subtitles\n\n' "$lang" >"${film%.mkv}.$lang.srt"
  done
}

echo "generating the library (once)…"
M="$ROOT/media/movies"
clip "$M/Night of the Living Dead (1968)/Night of the Living Dead (1968).mkv" 420 1280x720 libx264 "Night of the Living Dead"
beside "$M/Night of the Living Dead (1968)/Night of the Living Dead (1968).mkv"
# Two versions of one film.
clip "$M/Nosferatu (1922)/Nosferatu (1922) - 1080p.mkv" 420 1920x1080 libx264 "Nosferatu 1080p"
clip "$M/Nosferatu (1922)/Nosferatu (1922) - 480p.mkv" 420 854x480 libx264 "Nosferatu 480p"
clip "$M/Metropolis (1927)/Metropolis (1927).mkv" 420 1280x720 libx265 "Metropolis"
clip "$M/The General (1926)/The General (1926).mkv" 420 640x360 libx264 "The General"
clip "$M/His Girl Friday (1940)/His Girl Friday (1940).mkv" 420 640x360 libx264 "His Girl Friday"
clip "$M/Charade (1963)/Charade (1963).mkv" 420 640x360 libx264 "Charade"
clip "$M/The Kid (1921)/The Kid (1921).mkv" 420 640x360 libx264 "The Kid"
clip "$M/Sherlock Jr. (1924)/Sherlock Jr. (1924).mkv" 420 640x360 libx264 "Sherlock Jr."
S="$ROOT/media/shows"
for s in 1 2; do
  for e in 1 2 3 4; do
    code="$(printf 'S%02dE%02d' "$s" "$e")"
    clip "$S/The Beverly Hillbillies (1962)/Season $(printf '%02d' "$s")/The Beverly Hillbillies (1962) $code.mkv" 360 640x360 libx264 "Hillbillies $code"
  done
done
for e in 1 2 3; do
  code="$(printf 'S01E%02d' "$e")"
  clip "$S/Dragnet (1951)/Season 01/Dragnet (1951) $code.mkv" 360 640x360 libx264 "Dragnet $code"
done

if ! docker ps --format '{{.Names}}' | grep -qx "$NAME"; then
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  # Docker's own networks are where this machine's requests come from.
  docker run -d --name "$NAME" -p "127.0.0.1:$PORT:32400" --hostname "Attic" \
    -e ALLOWED_NETWORKS="172.16.0.0/12,192.168.0.0/16,127.0.0.1/8" \
    -v "$ROOT/config:/config" -v "$ROOT/transcode:/transcode" -v "$ROOT/media:/media:ro" \
    plexinc/pms-docker:latest >/dev/null
fi

echo -n "waiting for the server"
for _ in $(seq 1 90); do
  if curl -fsS -m 2 "$BASE/library/sections/all" >/dev/null 2>&1; then break; fi
  echo -n "."; sleep 2
done
echo

plex() { curl -fsS -m 60 -H 'Accept: application/json' -H 'X-Plex-Client-Identifier: dev-setup' "$@"; }

if ! plex "$BASE/library/sections/all" | grep -q '"Directory"'; then
  echo "first start: the libraries"
  # Not the `sections/all` of the documentation: 1.43.6 answers that with 404.
  plex -X POST "$BASE/library/sections?name=Movies&type=movie&agent=tv.plex.agents.movie&scanner=Plex%20Movie&language=en-US&location=%2Fmedia%2Fmovies" >/dev/null
  plex -X POST "$BASE/library/sections?name=Shows&type=show&agent=tv.plex.agents.series&scanner=Plex%20TV%20Series&language=en-US&location=%2Fmedia%2Fshows" >/dev/null
  echo "the libraries are being read; posters arrive within a minute or two"
fi

echo "Plex: $BASE"
echo "Live tests: PLEX_URL=$BASE bun test"
