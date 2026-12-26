// 50 ms per message, 16 kHz mono. Audio stays in memory.
class VoiceProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Int16Array(800);
    this.position = 0;
  }
  process(inputs) {
    const samples = inputs[0]?.[0];
    if (!samples) return true;
    for (const sample of samples) {
      this.frame[this.position++] = Math.round(
        Math.max(-1, Math.min(1, sample)) * 32767,
      );
      if (this.position === this.frame.length) {
        this.port.postMessage(this.frame);
        this.position = 0;
      }
    }
    return true;
  }
}
registerProcessor("iclare-voice", VoiceProcessor);
