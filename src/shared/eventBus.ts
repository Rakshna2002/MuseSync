/**
 * Shared, lightweight event bus for musical and lyric events.
 * Both visual engines subscribe to the same bus, but neither engine emits into
 * the other engine's rendering code. Each overlay window owns its own bus.
 */

export type SectionLevel = 0 | 1 | 2;
export type SectionName = "calm" | "groove" | "peak";

interface TimedEvent {
  /** performance.now() time when the event was produced. */
  time: number;
}

export interface BeatEvent extends TimedEvent {
  type: "beat";
  beatIndex: number;
  barIndex: number;
  beatInBar: number;
  bpm: number | null;
}

export interface BarEvent extends TimedEvent {
  type: "bar";
  barIndex: number;
  bpm: number | null;
}

export interface SectionEvent extends TimedEvent {
  type: "section";
  level: SectionLevel;
  name: SectionName;
  previous: SectionLevel | null;
  energy: number;
}

export interface LyricLineEvent extends TimedEvent {
  type: "lyricLine";
  index: number;
  playbackMs: number;
  text: string;
}

export type MusicEvent = BeatEvent | BarEvent | SectionEvent | LyricLineEvent;

type EventMap = {
  [K in MusicEvent["type"]]: Extract<MusicEvent, { type: K }>;
};

type Listener<T> = (event: T) => void;

export class EventBus {
  private listeners = new Map<MusicEvent["type"], Set<Listener<MusicEvent>>>();

  on<K extends keyof EventMap>(type: K, handler: Listener<EventMap[K]>): () => void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    const wrapped = handler as Listener<MusicEvent>;
    set.add(wrapped);
    return () => {
      set?.delete(wrapped);
    };
  }

  emit<K extends keyof EventMap>(event: EventMap[K]): void {
    const set = this.listeners.get(event.type);
    if (!set) return;
    for (const handler of Array.from(set)) {
      try {
        handler(event);
      } catch (err) {
        console.error(`[events] listener for ${event.type} failed`, err);
      }
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}

export const musicEvents = new EventBus();
