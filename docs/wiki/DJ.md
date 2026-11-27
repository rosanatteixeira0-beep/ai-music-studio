# DJ ◉

Songs in, a mixed DJ set out. The page measures every song, suggests an order and a transition for each pair, and
plays or exports the whole mix. Everything is measured on your PC.

## Add songs
- **Add songs…** or drag audio files (MP3, WAV, FLAC, M4A, OGG, AIFF) onto the page.
- Each song is analysed: **tempo** (BPM), **key** (also on the Camelot wheel, e.g. 8A), **energy** (1–10), the
  **drop** (first loud phrase) and the **mix-out point** (end of the last loud phrase), on a grid of bars and
  8-bar phrases.
- Wrong tempo (double or half)? Type the right BPM in the table: the grid and the cut points are measured again.
- **AI analysis (.json)…**: files of the All-In-One music structure analyzer (`allin1 -o out song.wav`) replace the
  grid and the sections with intro / verse / chorus / outro found by AI. The JSON must have the same name as the song.

## Order and transitions
- **Auto order**: starts with the calmest song, then neighbouring keys on the Camelot wheel, close tempos and rising
  energy.
- Each transition starts at the mix-out point of the outgoing song; its length follows the outro of that song and the
  intro of the next (4, 8, 16 or 32 bars), so the next drop lands when the old song ends.
- Types: **Bass swap** (the bass of the new song comes in halfway, the old one goes), **Fade**, **Filter** (high-pass
  sweep on the outgoing song, good for keys that clash) and **Hard cut** (suggested when the tempos are more than 10 %
  apart). **Mix out ±8 bars** moves the cut, **Listen** plays from just before the transition, **Reset** goes back to
  the suggestion.

## Play and export
- **Play / Stop** (or **Space** on this page), click the timeline to jump. **Master BPM** and **Match tempo**: each song
  is played at the master tempo when it is within 10 %; like a turntable, the pitch moves a little with the tempo.
- **Export WAV…** renders the whole mix (16-bit, 44.1 kHz). **Copy tracklist** gives the start time of every song for a
  YouTube or Mixcloud description.
