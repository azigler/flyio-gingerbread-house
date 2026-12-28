type Job = { house: string; address: string; controller: AbortController; run: () => Promise<void> }

export class Queue {
  running = new Set<Job>()
  waiting: Job[] = []
  closed = false

  busy(house: string) {
    return [...this.running, ...this.waiting].some(job => job.house === house)
  }

  full(address: string) {
    return this.waiting.length >= 30 || this.waiting.filter(job => job.address === address).length >= 2
  }

  add(job: Job) {
    this.waiting.push(job)
    job.controller.signal.addEventListener('abort', () => this.drain(), { once: true })
    this.drain()
  }

  private drain() {
    // An earlier turn for a house can itself be waiting on a busy address.
    const blocked = new Set<string>()
    for (const job of [...this.waiting]) {
      const aborted = job.controller.signal.aborted
      if (!aborted && (blocked.has(job.house) || this.running.size >= 3 || [...this.running].some(other =>
        other.address === job.address || other.house === job.house))) {
        blocked.add(job.house)
        continue
      }
      this.waiting.splice(this.waiting.indexOf(job), 1)
      if (!aborted) this.running.add(job)
      void job.run().finally(() => {
        this.running.delete(job)
        this.drain()
      })
    }
  }

  stop(id: string) {
    const first = [...this.running, ...this.waiting].find(job => job.house === id)
    first?.controller.abort()
  }

  shutdown() {
    this.closed = true
    for (const job of [...this.waiting, ...this.running]) job.controller.abort()
  }
}
