/**
 * Live segment detection & timing (core/README `segments/`).
 *
 * A segment is a distance range on the route. As the avatar advances we detect
 * entry/exit, time the traversal, and track a personal best. Pure logic, so it
 * can be unit tested and reused by the UI widget.
 */

export interface Segment {
  id: string;
  name: string;
  startM: number;
  endM: number;
}

export interface SegmentTiming {
  segment: Segment;
  /** Fraction 0..1 of the segment completed. */
  progress: number;
  elapsedMs: number;
}

export interface SegmentResult {
  segment: Segment;
  timeMs: number;
  isPB: boolean;
}

/** Divide a route into `count` equal-length sectors. */
export function makeSectors(totalDistanceM: number, count = 3): Segment[] {
  if (totalDistanceM <= 0 || count <= 0) return [];
  const len = totalDistanceM / count;
  return Array.from({ length: count }, (_, i) => ({
    id: `sector-${i + 1}`,
    name: `Sector ${i + 1}`,
    startM: i * len,
    endM: (i + 1) * len,
  }));
}

export class SegmentTracker {
  private entryMs = new Map<string, number>();
  private best = new Map<string, number>();
  private lastResults: SegmentResult[] = [];

  constructor(private segments: Segment[]) {}

  setSegments(segments: Segment[]): void {
    this.segments = segments;
    this.entryMs.clear();
    this.lastResults = [];
  }

  /** Personal best (ms) for a segment, if any. */
  personalBest(id: string): number | undefined {
    return this.best.get(id);
  }

  get results(): SegmentResult[] {
    return this.lastResults;
  }

  /**
   * Feed the current avatar distance/time. Returns the active segment timing
   * (or null when between segments) and pushes a result when one completes.
   */
  update(distanceM: number, elapsedMs: number): SegmentTiming | null {
    let active: SegmentTiming | null = null;

    for (const seg of this.segments) {
      const inside = distanceM >= seg.startM && distanceM < seg.endM;
      const past = distanceM >= seg.endM;

      if (inside) {
        if (!this.entryMs.has(seg.id)) this.entryMs.set(seg.id, elapsedMs);
        const enteredAt = this.entryMs.get(seg.id)!;
        const span = seg.endM - seg.startM;
        active = {
          segment: seg,
          progress: span > 0 ? (distanceM - seg.startM) / span : 1,
          elapsedMs: elapsedMs - enteredAt,
        };
      } else if (past && this.entryMs.has(seg.id)) {
        // Just completed this segment.
        const timeMs = elapsedMs - this.entryMs.get(seg.id)!;
        const prev = this.best.get(seg.id);
        const isPB = prev === undefined || timeMs < prev;
        if (isPB) this.best.set(seg.id, timeMs);
        this.entryMs.delete(seg.id);
        this.lastResults = [
          ...this.lastResults.filter((r) => r.segment.id !== seg.id),
          { segment: seg, timeMs, isPB },
        ];
      }
    }
    return active;
  }

  reset(): void {
    this.entryMs.clear();
    this.lastResults = [];
  }
}
