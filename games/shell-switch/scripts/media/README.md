# Store media (covers + trailer)

Everything is rendered from the real game: no mock-ups. Start the preview first:
`npx vite build && npx vite preview --port 4188 --host 127.0.0.1`.

- `node covers.mjs <dir>`: landscape 1920x1080, portrait 800x1200, square 800x800 (`*@2x.png`, downscale for upload).
- `node trailer.mjs landscape|portrait <dir>`: 30 fps frames, shots defined in `shots.mjs` (`ONLY=clown,lab` re-renders some).
- `node scout.mjs <dir>`: 3 quick stills per shot to check framing.
- `python3 endcard.py <coversDir> <trailerDir>`: end card frames from the covers.
- `node audio.mjs <dir>/audio.webm`: soundtrack from the game's music/SFX, timed to the shots.
- `./assemble.sh <trailerDir> land|port <out.mp4>`: final 30 s H.264 + AAC.
