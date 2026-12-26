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
  private idle?: ReturnType<typeof setTimeout>
  private generation = 0
  private readonly wave = new Uint8Array(new ArrayBuffer(256))

  constructor() {
    // A microphone that listens to a page nobody looks at is not nice.
    const leave = () => {
      this.generation++
      this.lost()
      this.close()
    }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) leave()
    })
    window.addEventListener('pagehide', leave)
  }

  async open(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw new Error('no microphone here')
    const generation = this.generation
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    if (document.hidden || generation !== this.generation) {
      for (const track of stream.getTracks()) track.stop()
      throw new DOMException('Page hidden', 'AbortError')
    }
    this.close()
    this.stream = stream
    for (const track of stream.getAudioTracks()) {
      const lost = () => { if (this.stream === stream) this.lost() }
      track.addEventListener('mute', lost)
      track.addEventListener('ended', lost)
    }
    this.quiet()
    try {
      this.sound ??= new AudioContext()
      this.meter = this.sound.createAnalyser()
      this.meter.fftSize = 512
      this.sound.createMediaStreamSource(stream).connect(this.meter)
    } catch {
      this.meter = null // The wave is a kindness. The recording works without it.
    }
  }

  private quiet(): void {
    if (!this.stream) return
    for (const track of this.stream.getAudioTracks()) track.enabled = false
    clearTimeout(this.idle)
    this.idle = setTimeout(() => this.close(), 120_000)
  }

  private close(): void {
    clearTimeout(this.idle)
    this.recorder = null
    for (const track of this.stream?.getTracks() ?? []) track.stop()
    this.stream = null
    this.meter = null
    this.sound?.close().catch(() => {})
    this.sound = null
  }

  live(): boolean {
    const track = this.stream?.getAudioTracks()[0]
    return track?.readyState === 'live' && !track.muted
  }

  start(): void {
    if (!this.stream) throw new Error('not open')
    clearTimeout(this.idle)
    try {
      this.sound?.resume().catch(() => {})
      const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t))
      this.parts = []
      this.recorder = new MediaRecorder(this.stream, { audioBitsPerSecond: 32_000, ...(type ? { mimeType: type } : {}) })
      this.recorder.addEventListener('dataavailable', (e) => {
        if (e.data.size) this.parts.push(e.data)
      })
      for (const track of this.stream.getAudioTracks()) track.enabled = true
      this.recorder.start()
    } catch (error) {
      this.close()
      throw error
    }
  }

  stop(): Promise<Blob> {
    const recorder = this.recorder
    this.recorder = null
    this.quiet()
    const done = () => new Blob(this.parts, { type: recorder?.mimeType || this.parts[0]?.type || 'audio/webm' })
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
