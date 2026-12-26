// Accesso al microfono. Tutto resta nel browser: l'audio non viene registrato né inviato.
export class Voice {
  constructor(onEvent) {
    this.onEvent = onEvent;
    this.active = false;
    this.sensitivity = 12;
  }

  async open({ headphones = true, deviceId } = {}) {
    this.close();
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Il microfono funziona solo su localhost o https.');
    }
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: deviceId ? { exact: deviceId } : undefined,
        channelCount: 1,
        // I filtri del browser "mangiano" proprio gli attacchi secchi: spenti in cuffia.
        // Con le casse serve almeno la cancellazione d'eco, o i colpi si attivano da soli.
        echoCancellation: !headphones,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    this.context = new AudioContext({ latencyHint: 0 });
    await this.context.audioWorklet.addModule('js/voice-worklet.js');
    await this.context.resume();
    this.source = this.context.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.context, 'ono-voice', { numberOfInputs: 1, numberOfOutputs: 0 });
    this.node.port.onmessage = ({ data }) => this.onEvent(data);
    this.node.port.postMessage({ sensitivity: this.sensitivity });
    this.source.connect(this.node);
    this.active = true;
  }

  setSensitivity(value) {
    this.sensitivity = value;
    this.node?.port.postMessage({ sensitivity: value });
  }

  async devices() {
    const list = await navigator.mediaDevices.enumerateDevices();
    return list.filter((device) => device.kind === 'audioinput');
  }

  close() {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.context?.close();
    this.stream = null;
    this.context = null;
    this.node = null;
    this.active = false;
  }
}
