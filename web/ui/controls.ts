import type { IconName } from './icons.ts';
import type { translator } from '../language.ts';

export interface ViewControls {
  document: Document;
  t: ReturnType<typeof translator>;
  el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K];
  button(label: string, action: () => void | Promise<void>, options?: { className?: string; icon?: IconName; title?: string; disabled?: boolean }): HTMLButtonElement;
  icon(name: IconName): SVGSVGElement;
  pill(status: string, text?: string): HTMLElement;
  progress(percent?: number): HTMLElement;
  time(date?: string): string;
  dateTime(date: string): string;
  value(input: unknown, suffix?: string, digits?: number): string;
  formatNumber(input: number, digits?: number): string;
}
