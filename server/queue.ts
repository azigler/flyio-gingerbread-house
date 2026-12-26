type Job = { house: string; address: string; controller: AbortController; run: () => Promise<void> }

export class Queue {
  running = new Set<Job>()
  waiting: Job[] = []
  closed = false

  add(job: Job) {
    this.waiting.push(job)
    job.controller.signal.addEventListener('abort', () => this.drain(), { once: true })
    this.drain()
  }

  drain() {
    for (const job of [...this.waiting]) {
      const aborted = job.controller.signal.aborted
      if (!aborted && (this.running.size >= 3 || [...this.running].some(other =>
        other.address === job.address || other.house === job.house))) continue
      this.waiting.splice(this.waiting.indexOf(job), 1)
      if (!aborted) this.running.add(job)
      void job.run().finally(() => {
        this.running.delete(job)
        this.drain()
      })
    }
  }

  stop(id: string) {
    for (const job of this.running) if (job.house === id) job.controller.abort()
  }

  shutdown() {
    this.closed = true
    for (const job of [...this.waiting, ...this.running]) job.controller.abort()
  }
}
