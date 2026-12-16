import { CLIPS } from "./FilmFrames.ts";

/** Short, cross-faded windows of the actual soundtrack. Scrubbing never starts an autonomous audio stream. */
export class FilmSound {
  private context: AudioContext | null = null;
  private forward: (AudioBuffer | null)[] = [];
  private reverse: (AudioBuffer | null)[] = [];
  private bus: GainNode | null = null;
  private lastGrain = -Infinity;
  private direction = 0;
  private load: Promise<void> | null = null;

  async enable() {
    const context = this.context ??= new AudioContext();
    await context.resume();
    if (!this.bus) {
      this.bus = context.createGain();
      this.bus.gain.value = 0;
      this.bus.connect(context.destination);
    }
    this.load ??= Promise.all(CLIPS.map(spec => fetch(spec.audio).then(response => {
      if (!response.ok) throw new Error("Soundtrack unavailable");
      return response.arrayBuffer();
    }).then(bytes => context.decodeAudioData(bytes)))).then(buffers => {
      this.forward = buffers;
      this.reverse = buffers.map(buffer => {
        const reverse = context.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
        for (let c = 0; c < buffer.numberOfChannels; c++) reverse.getChannelData(c).set(buffer.getChannelData(c).slice().reverse());
        return reverse;
      });
    }).catch(error => { this.load = null; throw error; });
    await this.load;
  }

  grain(clip: number, time: number, direction: number, speed: number) {
    const {context, bus} = this;
    const buffer = direction >= 0 ? this.forward[clip] : this.reverse[clip];
    if (!context || !bus || !buffer || context.state !== "running") return;
    const now = context.currentTime;
    if (Math.sign(direction) === this.direction && now - this.lastGrain < 0.026) return;
    this.direction = Math.sign(direction);
    const rate = Math.max(0.55, Math.min(3.0, speed));
    const offset = Math.max(0, Math.min(buffer.duration - 0.002, direction >= 0 ? time : buffer.duration - time));
    const length = Math.min(0.048, (buffer.duration - offset) / rate);
    if (length < 0.012) return;
    this.lastGrain = now;
    const node = context.createBufferSource();
    const envelope = context.createGain();
    node.buffer = buffer;
    node.playbackRate.value = rate;
    envelope.gain.setValueAtTime(0, now);
    envelope.gain.linearRampToValueAtTime(0.65, now + Math.min(0.009, length * 0.3));
    envelope.gain.linearRampToValueAtTime(0, now + length);
    bus.gain.setTargetAtTime(0.85, now, 0.006);
    node.connect(envelope).connect(bus);
    node.start(now, offset, length * rate);
    node.onended = () => { node.disconnect(); envelope.disconnect(); };
  }

  silence() {
    if (!this.context || !this.bus) return;
    const now = this.context.currentTime;
    this.bus.gain.cancelScheduledValues(now);
    this.bus.gain.setTargetAtTime(0, now, 0.006);
  }

  close() { void this.context?.close(); }
}
