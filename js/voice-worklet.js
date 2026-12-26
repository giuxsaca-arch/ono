import { VoiceCore } from './voice-core.js';

class VoiceProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.core = new VoiceCore(sampleRate, (event) => this.port.postMessage(event));
    this.port.onmessage = ({ data }) => {
      if (data.sensitivity) this.core.setSensitivity(data.sensitivity);
    };
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (channel) this.core.process(channel);
    return true;
  }
}

registerProcessor('ono-voice', VoiceProcessor);
