import { describe, expect, it } from 'vitest';
import { isSoftwareRendererString } from './webglSupport';

describe('isSoftwareRendererString', () => {
  it('detects common headless/software WebGL renderers', () => {
    expect(isSoftwareRendererString('Google Inc. (Google) | ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)')).toBe(true);
    expect(isSoftwareRendererString('llvmpipe (LLVM 15.0.7, 256 bits)')).toBe(true);
    expect(isSoftwareRendererString('Mesa OffScreen Software Rasterizer')).toBe(true);
    expect(isSoftwareRendererString('Lavapipe')).toBe(true);
    expect(isSoftwareRendererString('Microsoft Basic Render Driver')).toBe(true);
  });

  it('does not flag hardware GPU renderer strings', () => {
    expect(isSoftwareRendererString('Apple Inc. | Apple GPU')).toBe(false);
    expect(isSoftwareRendererString('Apple Inc. | Apple M3 Max')).toBe(false);
    expect(isSoftwareRendererString('ANGLE (NVIDIA, NVIDIA GeForce RTX 4080 Direct3D11 vs_5_0 ps_5_0)')).toBe(false);
    expect(isSoftwareRendererString('AMD Radeon RX 7800 XT')).toBe(false);
    expect(isSoftwareRendererString('Intel(R) Iris(R) Xe Graphics')).toBe(false);
    expect(isSoftwareRendererString('')).toBe(false);
  });
});
