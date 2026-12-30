export interface WebGLProbeResult {
  hasWebGL2: boolean;
  isSoftware: boolean;
  rendererInfo: string;
}

const SOFTWARE_RENDERER_PATTERN =
  /swiftshader|llvmpipe|software|mesa offscreen|lavapipe|basic render|microsoft basic render/i;

export function isSoftwareRendererString(rendererStr: string): boolean {
  if (!rendererStr) return false;
  return SOFTWARE_RENDERER_PATTERN.test(rendererStr);
}

export function probeWebGLCapabilities(): WebGLProbeResult {
  if (typeof document === 'undefined') {
    return { hasWebGL2: false, isSoftware: false, rendererInfo: 'no-dom' };
  }

  let canvas: HTMLCanvasElement | null = null;
  let gl: WebGL2RenderingContext | null = null;
  try {
    canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    gl = canvas.getContext('webgl2', {
      antialias: false,
      depth: false,
      stencil: false,
      failIfMajorPerformanceCaveat: false,
      powerPreference: 'default',
    });

    if (!gl) {
      return { hasWebGL2: false, isSoftware: false, rendererInfo: 'webgl2-unavailable' };
    }

    const parts: string[] = [];
    try {
      const baseVendor = gl.getParameter(gl.VENDOR);
      const baseRenderer = gl.getParameter(gl.RENDERER);
      if (baseVendor) parts.push(String(baseVendor));
      if (baseRenderer) parts.push(String(baseRenderer));
    } catch {
      // Ignore parameter read errors on restricted contexts
    }

    try {
      const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
      if (debugExt) {
        const unmaskedVendor = gl.getParameter(debugExt.UNMASKED_VENDOR_WEBGL);
        const unmaskedRenderer = gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL);
        if (unmaskedVendor) parts.push(String(unmaskedVendor));
        if (unmaskedRenderer) parts.push(String(unmaskedRenderer));
      }
    } catch {
      // Ignore debug extension access errors
    }

    const rendererInfo = parts.filter(Boolean).join(' | ') || 'webgl2-unknown';
    const isSoftware = isSoftwareRendererString(rendererInfo);

    return {
      hasWebGL2: true,
      isSoftware,
      rendererInfo,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      hasWebGL2: false,
      isSoftware: false,
      rendererInfo: `probe-error: ${msg}`,
    };
  } finally {
    if (gl) {
      try {
        const loseExt = gl.getExtension('WEBGL_lose_context');
        loseExt?.loseContext();
      } catch {
        // Ignore cleanup errors
      }
    }
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}
