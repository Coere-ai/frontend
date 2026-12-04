/** Thin WebGL2 helpers. No state tracking beyond what one renderer needs. */

export type GL = WebGL2RenderingContext;

export interface Program {
  program: WebGLProgram;
  loc: (name: string) => WebGLUniformLocation | null;
  /** True once the driver has finished compiling and linking (always true without KHR_parallel_shader_compile). */
  done: () => boolean;
  /** Throws the compile or link log if it failed. Call once `done` is true. */
  verify: () => void;
}

/** Programs compile off the main thread where the browser offers KHR_parallel_shader_compile. */
const COMPLETION_STATUS_KHR = 0x91b1;

function numbered(src: string) { return src.split("\n").map((l, i) => `${String(i + 1).padStart(4)} ${l}`).join("\n"); }

export function createProgram(gl: GL, vs: string, fs: string, label: string): Program {
  // With the extension, compile and link run on the driver's own threads, and asking for their
  // status right away would wait for them on the main thread. So the checks wait for verify().
  const parallel = !!gl.getExtension("KHR_parallel_shader_compile");
  const make = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const program = gl.createProgram()!;
  const v = make(gl.VERTEX_SHADER, vs), f = make(gl.FRAGMENT_SHADER, fs);
  gl.attachShader(program, v); gl.attachShader(program, f);
  ["a_pos", "a_nrm", "a_col", "a_extra"].forEach((n, i) => gl.bindAttribLocation(program, i, n));
  gl.linkProgram(program);
  let checked = false;
  const verify = () => {
    if (checked) return; checked = true;
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      for (const [s, src] of [[v, vs], [f, fs]] as const) {
        if (gl.getShaderParameter(s, gl.COMPILE_STATUS)) continue;
        const log = gl.getShaderInfoLog(s) ?? "";
        const line = Number(log.match(/ERROR: \d+:(\d+)/)?.[1] ?? 1);
        const near = numbered(src).split("\n").slice(Math.max(0, line - 4), line + 3).join("\n");
        throw new Error(`dot-art: ${label} ${s === v ? "vertex" : "fragment"} shader failed\n${log}\n${near}`);
      }
      throw new Error(`dot-art: ${label} link failed\n${gl.getProgramInfoLog(program)}`);
    }
    gl.deleteShader(v); gl.deleteShader(f);
    // Every uniform's location now, before any draw: asking for one later is a round trip that
    // waits for all queued GPU work, so the first frame would sit on the main thread while the
    // driver builds its pipelines. A name the program does not use reads as null, no round trip.
    const n = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) {
      const name = gl.getActiveUniform(program, i)?.name; if (!name) continue;
      const at = gl.getUniformLocation(program, name);
      cache.set(name, at); if (name.endsWith("[0]")) cache.set(name.slice(0, -3), at);
    }
    known = true;
  };
  const cache = new Map<string, WebGLUniformLocation | null>();
  let known = false;
  if (!parallel) verify();
  return {
    program,
    loc: (n) => { if (!cache.has(n)) cache.set(n, known ? null : gl.getUniformLocation(program, n)); return cache.get(n)!; },
    done: () => checked || !parallel || gl.isContextLost() || !!gl.getProgramParameter(program, COMPLETION_STATUS_KHR),
    verify,
  };
}

export interface Target { fbo: WebGLFramebuffer; tex: WebGLTexture[]; w: number; h: number; depth?: WebGLRenderbuffer }

export function createTarget(gl: GL, w: number, h: number, o: { count?: number; half?: boolean; depth?: boolean; linear?: boolean } = {}): Target {
  const fbo = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  const tex: WebGLTexture[] = [], bufs: number[] = [];
  for (let i = 0; i < (o.count ?? 1); i++) {
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, o.half ? gl.RGBA16F : gl.RGBA8, w, h);
    const f = o.linear === false ? gl.NEAREST : gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0);
    tex.push(t); bufs.push(gl.COLOR_ATTACHMENT0 + i);
  }
  gl.drawBuffers(bufs);
  let depth: WebGLRenderbuffer | undefined;
  if (o.depth) {
    depth = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  }
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  return { fbo, tex, w, h, depth };
}

export function deleteTarget(gl: GL, t?: Target) {
  if (!t) return;
  t.tex.forEach((x) => gl.deleteTexture(x));
  if (t.depth) gl.deleteRenderbuffer(t.depth);
  gl.deleteFramebuffer(t.fbo);
}

/** Fullscreen triangle, no buffers. */
export const VS_FULL = `#version 300 es
out vec2 v_uv;
void main(){ vec2 p=vec2((gl_VertexID<<1)&2, gl_VertexID&2); v_uv=p; gl_Position=vec4(p*2.-1.,0.,1.); }`;
