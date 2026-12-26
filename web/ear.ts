// The microphone. It opens at the first hold and stays quiet between holds.
import type { Ear } from './hold.ts'

const TYPES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg']

export class Microphone implements Ear {
  private stream: MediaStream | null = null
  private recorder: MediaRecorder | null = null
  private parts: Blob[] = []
  private lost: () => void = () => {}
  private sound: AudioContext | null = null
  private meter: AnalyserNode | null = null
  private readonly wave = new Uint8Array(new ArrayBuffer(256))

  constructor() {
    // A microphone that listens to a page nobody looks at is not nice.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.close()
    })
  }

  async open(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw new Error('no microphone here')
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    this.close()
    this.stream = stream
    for (const track of stream.getAudioTracks()) {
      track.enabled = false
      track.addEventListener('mute', () => this.lost())
      track.addEventListener('ended', () => this.lost())
    }
    try {
      this.sound ??= new AudioContext()
      this.meter = this.sound.createAnalyser()
      this.meter.fftSize = 512
      this.sound.createMediaStreamSource(stream).connect(this.meter)
    } catch {
      this.meter = null // The wave is a kindness. The recording works without it.
    }
  }

  private close(): void {
    for (const track of this.stream?.getTracks() ?? []) track.stop()
    this.stream = null
  }

  live(): boolean {
    const track = this.stream?.getAudioTracks()[0]
    return track?.readyState === 'live' && !track.muted
  }

  start(): void {
    if (!this.stream) throw new Error('not open')
    for (const track of this.stream.getAudioTracks()) track.enabled = true
    this.sound?.resume().catch(() => {})
    const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t))
    this.parts = []
    this.recorder = new MediaRecorder(this.stream, { audioBitsPerSecond: 32_000, ...(type ? { mimeType: type } : {}) })
    this.recorder.addEventListener('dataavailable', (e) => {
      if (e.data.size) this.parts.push(e.data)
    })
    this.recorder.start()
  }

  stop(): Promise<Blob> {
    const recorder = this.recorder
    this.recorder = null
    const done = () => {
      for (const track of this.stream?.getAudioTracks() ?? []) track.enabled = false
      return new Blob(this.parts, { type: recorder?.mimeType || this.parts[0]?.type || 'audio/webm' })
    }
    if (!recorder || recorder.state === 'inactive') return Promise.resolve(done())
    return new Promise((ready) => {
      recorder.addEventListener('stop', () => ready(done()), { once: true })
      recorder.stop()
    })
  }

  onLost(tell: () => void): void {
    this.lost = tell
  }

  /** How loud it is now, 0 to 1. */
  level(): number {
    if (!this.meter) return 0
    this.meter.getByteTimeDomainData(this.wave)
    let sum = 0
    for (const v of this.wave) sum += (v - 128) ** 2
    return Math.min(1, (Math.sqrt(sum / this.wave.length) / 128) * 5)
  }
}
