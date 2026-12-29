#!/bin/sh
# Final render: 1920x1080, 30 fps, 4-subframe motion blur, 82 s, split into four parallel segments
# (render(t) is a pure function of t, so segments are independent), then joined and muxed with the mix.
set -e
cd "$(dirname "$0")"
PY=/Users/haoo/.venvs/opus-video/bin/python
R=/Users/haoo/.claude/skills/xilo-opus-video/scripts/render.py
mkdir -p out/seg
start=$(date +%s)
for i in 0 1 2 3; do
  s=$(echo "$i * 20.5" | bc)
  "$PY" "$R" index.html "out/seg/seg$i.mp4" --size 1920x1080 --fps 30 --start "$s" --duration 20.5 --subframes 4 --crf 14 > "out/seg/seg$i.log" 2>&1 &
done
wait
printf "file 'seg0.mp4'\nfile 'seg1.mp4'\nfile 'seg2.mp4'\nfile 'seg3.mp4'\n" > out/seg/list.txt
ffmpeg -v error -y -f concat -safe 0 -i out/seg/list.txt -c copy out/seg/video.mp4
ffmpeg -v error -y -i out/seg/video.mp4 -i audio/mix_norm.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k out/final.mp4
tail -n 1 out/seg/seg*.log
ffprobe -v error -count_frames -show_entries stream=codec_type,width,height,r_frame_rate,nb_read_frames,duration -of compact out/final.mp4
echo "total wall time: $(( $(date +%s) - start ))s"
