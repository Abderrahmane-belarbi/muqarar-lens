// Each model and the spreadsheet worker have their own FIFO. A disconnected
// client leaves the line immediately without cancelling another client's job.
export class WorkQueue {
  private running = false;
  private pending = new Set<() => void>();

  async run<T>(signal: AbortSignal, work: () => Promise<T>, waiting?: () => void) {
    signal.throwIfAborted();
    if (this.running) {
      // Requests already hold an image or a workbook in memory.
      if (this.pending.size >= 16) throw Error('طابور المعالجة ممتلئ. أعد المحاولة بعد قليل.');
      waiting?.();
      signal.throwIfAborted();
      await new Promise<void>((resolve, reject) => {
        const resume = () => {
          signal.removeEventListener('abort', cancel);
          resolve();
        };
        const cancel = () => {
          this.pending.delete(resume);
          reject(signal.reason);
        };
        this.pending.add(resume);
        signal.addEventListener('abort', cancel, { once: true });
      });
    }
    this.running = true;
    try {
      signal.throwIfAborted();
      return await work();
    } finally {
      const next = this.pending.values().next().value;
      if (next) {
        this.pending.delete(next);
        next();
      } else this.running = false;
    }
  }
}
