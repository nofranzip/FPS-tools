// Núcleo de FPSmouse: usa la lógica de dispositivos (drivers HID) sin la interfaz original.
import * as C from "./device/controller";
import { ensureDisplayLocale } from "./i18n/index";

declare global { interface Window { FPSMouseCore: unknown } }

let started = false;
window.FPSMouseCore = {
  async start() {
    if (started) return;
    started = true;
    try { await ensureDisplayLocale("es" as never); } catch { /* idioma por defecto */ }
    C.start();
  },
  subscribe: C.subscribe,
  getSnapshot: C.getSnapshot,
  connect: C.connect,
  selectDevice: C.selectAuthorizedDevice,
  forgetDevice: C.removeAuthorizedDevice,
  applyDpiValue: C.applyDpiValue,
  applyDpiStageValue: C.applyDpiStageValue,
  applyActiveDpiStage: C.applyActiveDpiStage,
  applyDpiStageCount: C.applyDpiStageCount,
  applyDpiStageColor: C.applyDpiStageColor,
  applyPollingRate: C.applyPollingRate,
  applyLiftOffDistance: C.applyLiftOffDistance,
  applyDebounce: (ms: number) => C.applyPulsarValue("debounce", ms),
  applySleep: (s: number) => C.applyPulsarValue("sleep", s),
  applyLighting: C.applyLighting,
  applyButton: C.applyDeviceButtonMapping,
  applyRazerButton: C.applyRazerButtonMapping,
  applyLogitechButton: C.applyButtonMapping,
  save: C.flashPendingChanges,
  discard: C.revertPendingChanges,
};
