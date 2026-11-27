# DJ ◉

Songs in, a mixed DJ set out. The page measures every song, suggests an order and a transition for each pair, and
plays or exports the whole mix. Everything is measured on your PC.

## Add songs
- **Add songs…** or drag audio files (MP3, WAV, FLAC, M4A, OGG, AIFF) onto the page.
- Each song is analysed: **tempo** (BPM), **key** (also on the Camelot wheel, e.g. 8A), **energy** (1–10), the
  **drop** (first loud phrase) and the **mix-out point** (end of the last loud phrase), on a grid of bars and
  8-bar phrases.
- With the engine **Beat grid (Beat This!)** (Settings → AI Engines, small) the grid comes from an AI beat and downbeat
  tracker (Beat This!, JKU Linz, MIT) and the song shows **AI grid**; without it the page measures the grid itself.
- Wrong tempo (double or half)? Type the right BPM in the table: the grid and the cut points are measured again.
- **AI analysis (.json)…**: files of the All-In-One music structure analyzer (`allin1 -o out song.wav`) replace the
  grid and the sections with intro / verse / chorus / outro found by AI. The JSON must have the same name as the song.

## Order and transitions
- **Auto order** with an energy curve: **Energy rising** (warm up to the end), **Peak in the middle** or **Waves**;
  neighbouring keys on the Camelot wheel and close tempos follow each other, **favourite pairs** (☆ on a transition)
  stay together in every set.
- Under a transition the page names songs later in the set that would fit better after this one: **Put it next**.
- A transition you change is remembered for that pair of songs (by name) and used again in later sets; **Reset** goes
  back to the suggestion.
- Each transition starts at the mix-out point of the outgoing song; its length follows the outro of that song and the
  intro of the next (4, 8, 16 or 32 bars), so the next drop lands when the old song ends.
- Types: **Bass swap** (the bass of the new song comes in halfway, the old one goes), **Fade**, **Filter** (high-pass
  sweep on the outgoing song, good for keys that clash), **Echo out** (the old song ends in echoes in time with the
  master tempo), **Riser** (a rising noise sweep builds up to the next song), **Stems** (the new drums come first, the
  melodies cross, the basses swap at half time and the voices change last, so two singers never sing at once; press
  **Stems** on both songs first, which separates them with Demucs and needs the AI engine) and **Hard cut** (suggested
  when the tempos are more than 10 % apart). **Mix out ±8 bars** moves the cut, **Listen** plays from just before the transition, **Reset** goes back to
  the suggestion.

## Effects
- **FX** on a song: low, mid and high EQ, a filter knob (left low-pass, right high-pass), echo (in time with the master
  tempo) and reverb. Double-click a slider to reset it.

## Play and export
- **Play / Stop** (or **Space** on this page), click the timeline to jump. **Master BPM** and **Match tempo**: each song
  is played at the master tempo when it is within 10 %. **Keep key** (on by default) keeps each song's pitch while its tempo changes (Signalsmith Stretch); off, the pitch moves with the tempo like on a turntable.
- **Export WAV…** renders the whole mix (16-bit, 44.1 kHz); **Mix → Mastering…** saves it and opens it on the
  Mastering page. **Copy tracklist** gives the start time of every song for a
  YouTube or Mixcloud description.

## AI agents (MCP)
The tools `app_dj_get_set`, `app_dj_add_songs`, `app_dj_auto_order`, `app_dj_move_song`, `app_dj_set_transition`,
`app_dj_set_master`, `app_dj_set_bpm`, `app_dj_set_effects`, `app_dj_split_stems`, `app_dj_transport` and
`app_dj_export` let an AI assistant build and change the set on this page (see [[MCP]]).
