/**
 * Painterly volumetric cumulus sky canvas (WebGL2/WebGL1 shader with smooth 2D fallback).
 * Soft Turner/Constable morning & golden-hour cloudscapes melting into warm paper (#f5f4f2).
 */

const VERT = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG = `
precision highp float;
varying vec2 v_uv;
uniform vec2 u_res;
uniform float u_time;
uniform float u_dusk;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 6; i++) {
    v += a * noise(p);
    p = rot * p * 2.04 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = v_uv;
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = vec2((uv.x - 0.5) * aspect, uv.y);

  // Sky base gradient (morning slate-blue vs calm warm dusk)
  vec3 morningTop = vec3(0.55, 0.67, 0.78);
  vec3 morningMid = vec3(0.77, 0.84, 0.90);
  vec3 paper = vec3(0.961, 0.957, 0.949);

  vec3 duskTop = vec3(0.27, 0.33, 0.45);
  vec3 duskMid = vec3(0.66, 0.58, 0.59);
  vec3 duskLow = vec3(0.89, 0.78, 0.69);

  vec3 skyTop = mix(morningTop, duskTop, u_dusk);
  vec3 skyMid = mix(morningMid, duskMid, u_dusk);
  vec3 skyLow = mix(paper, duskLow, u_dusk);

  vec3 sky = mix(skyMid, skyTop, smoothstep(0.35, 1.0, uv.y));
  sky = mix(skyLow, sky, smoothstep(0.04, 0.58, uv.y));

  // Layered drifting painterly cumulus clouds
  float t = u_time * 0.018;
  vec2 q = vec2(fbm(p * 1.6 + vec2(t * 0.4, 0.0)), fbm(p * 1.6 + vec2(5.2, 1.3)));
  float c1 = fbm(p * 2.1 + 1.15 * q + vec2(t, -t * 0.2));
  float c2 = fbm(p * 3.8 - 0.6 * q + vec2(t * 1.4, 2.4));

  // Keep center-top slightly calmer for headline legibility, fuller billows on left & right flanks
  float flank = smoothstep(0.08, 0.62, abs(uv.x - 0.5) * 1.65) * 0.24;
  float density = smoothstep(0.40, 0.84, c1 * 0.78 + c2 * 0.26 + flank);

  // Sunlit cloud highlight + soft cool underbelly
  float lightSample = fbm(p * 2.1 + 1.15 * q + vec2(t - 0.03, -t * 0.2 + 0.045));
  float rim = clamp((lightSample - c1) * 3.4 + 0.55, 0.0, 1.0);

  vec3 cloudShadow = mix(vec3(0.74, 0.80, 0.86), vec3(0.46, 0.44, 0.52), u_dusk);
  vec3 cloudLit = mix(vec3(0.992, 0.985, 0.968), vec3(0.98, 0.88, 0.78), u_dusk);
  vec3 cloudCol = mix(cloudShadow, cloudLit, smoothstep(0.2, 0.88, rim));

  vec3 col = mix(sky, cloudCol, density * 0.9);

  // Melt seamlessly into warm alabaster paper on morning hero
  if (u_dusk < 0.5) {
    float melt = 1.0 - smoothstep(0.0, 0.34, uv.y);
    col = mix(col, paper, melt);
    // Gentle center halo behind headline
    float halo = exp(-dot((uv - vec2(0.5, 0.66)) * vec2(1.4, 2.4), (uv - vec2(0.5, 0.66)) * vec2(1.4, 2.4)));
    col = mix(col, paper, halo * 0.34);
  }

  // Subtle museum canvas grain
  float grain = (hash(gl_FragCoord.xy) - 0.5) * 0.014;
  gl_FragColor = vec4(clamp(col + grain, 0.0, 1.0), 1.0);
}
`;

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    gl.deleteShader(s);
    return null;
  }
  return s;
}

export function mountSkyCanvases(): void {
  const canvases = [...document.querySelectorAll<HTMLCanvasElement>("[data-sky-canvas]")];
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  for (const canvas of canvases) {
    const isDusk = canvas.dataset.skyCanvas === "dusk" ? 1 : 0;
    const gl =
      canvas.getContext("webgl", { alpha: false, antialias: false }) ??
      (canvas.getContext("experimental-webgl") as WebGLRenderingContext | null);

    if (!gl) continue;

    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) continue;

    const prog = gl.createProgram();
    if (!prog) continue;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) continue;

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    const posLoc = gl.getAttribLocation(prog, "a_pos");
    const resLoc = gl.getUniformLocation(prog, "u_res");
    const timeLoc = gl.getUniformLocation(prog, "u_time");
    const duskLoc = gl.getUniformLocation(prog, "u_dusk");

    let visible = true;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
      const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };

    const draw = (tSec: number) => {
      resize();
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(resLoc, canvas.width, canvas.height);
      gl.uniform1f(timeLoc, tSec);
      gl.uniform1f(duskLoc, isDusk);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };

    draw(12.0);
    if (reduce) continue;

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) visible = e.isIntersecting;
      },
      { threshold: 0.01 },
    );
    io.observe(canvas);

    const start = performance.now();
    const tick = (now: number) => {
      if (visible && !document.hidden) {
        draw(12.0 + (now - start) / 1000);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}
