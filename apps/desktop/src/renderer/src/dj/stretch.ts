// Key lock for the DJ page: a song plays at another tempo without changing its pitch. Uses Signalsmith Stretch
// (MIT, https://signalsmith-audio.co.uk/code/stretch/), its official Web Audio release (WASM in an AudioWorklet),
// in live playback and in the offline export alike.
import SignalsmithStretch from 'signalsmith-stretch'

export interface StretchNode extends AudioWorkletNode {
  addBuffers: (buffers: Float32Array[], transfer?: Transferable[]) => Promise<number>
  schedule: (s: { output?: number; active?: boolean; input?: number; rate?: number; semitones?: number }) => Promise<void>
}

/** a stretch node holding a copy of the song (stereo); play it with schedule({ output, active, input, rate }) */
export async function stretchNode(ctx: BaseAudioContext, buf: AudioBuffer): Promise<StretchNode> {
  const node = (await (SignalsmithStretch as unknown as (c: BaseAudioContext, o?: AudioWorkletNodeOptions) => Promise<StretchNode>)(ctx, {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
  }))
  // the node reads its audio at the context's sample rate: convert the song first when they differ
  let src = buf
  if (buf.sampleRate !== ctx.sampleRate) {
    const oc = new OfflineAudioContext(2, Math.ceil(buf.duration * ctx.sampleRate), ctx.sampleRate)
    const s = oc.createBufferSource()
    s.buffer = buf; s.connect(oc.destination); s.start()
    src = await oc.startRendering()
  }
  const l = src.getChannelData(0).slice(), r = (src.numberOfChannels > 1 ? src.getChannelData(1) : src.getChannelData(0)).slice()
  await node.addBuffers([l, r], [l.buffer, r.buffer])
  return node
}
