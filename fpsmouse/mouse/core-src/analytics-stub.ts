export const ANALYTICS_READY_EVENT = "fpsmouse-analytics-ready";
export function analyticsEnabled(): boolean { return false; }
export function setAnalyticsEnabled(_e: boolean): void {}
export function analyticsAvailable(): boolean { return false; }
export interface DeviceFacts { vendorId?: number; productId?: number; productName?: string }
export function deviceProps(_d: unknown): Record<string, string | number> { return {}; }
export function scrubError(error: unknown): { error_name: string; error_message: string } {
  const e = error as { name?: string; message?: string };
  return { error_name: String(e?.name ?? "Error"), error_message: String(e?.message ?? error) };
}
export function track(_event: string, _props?: Record<string, unknown>): void {}
