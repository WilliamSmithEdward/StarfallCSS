import { compileStarfall } from '../core/compiler.js';
import { sf } from '../helper/sf.js';
import { initStarfallRuntime, type StarfallRuntimeController } from './index.js';

declare global {
  interface Window {
    Starfall?: {
      compile: typeof compileStarfall;
      sf: typeof sf;
      init: typeof initStarfallRuntime;
      instance?: StarfallRuntimeController;
    };
  }
}

export function mountGlobalStarfall(): StarfallRuntimeController | undefined {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return undefined;
  }

  const attrFromScript =
    document.currentScript?.getAttribute('data-attr') ?? 'data-sf';

  const start = () => {
    const controller = initStarfallRuntime({ attribute: attrFromScript });
    window.Starfall = {
      compile: compileStarfall,
      sf,
      init: initStarfallRuntime,
      instance: controller,
    };
    return controller;
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
    return undefined;
  }

  return start();
}

mountGlobalStarfall();
