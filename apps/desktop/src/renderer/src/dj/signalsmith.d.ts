// the official Web Audio release of Signalsmith Stretch ships without type declarations
declare module 'signalsmith-stretch' {
  const SignalsmithStretch: (ctx: BaseAudioContext, options?: AudioWorkletNodeOptions) => Promise<AudioWorkletNode>
  export default SignalsmithStretch
}
