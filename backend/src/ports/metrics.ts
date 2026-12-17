export interface Metrics {
  count(name: string, value?: number, dimensions?: Record<string, string>): void;
  duration(name: string, ms: number, dimensions?: Record<string, string>): void;
}
