// Draws image parts as bendable meshes with WebGL (the idea behind Live2D's ArtMesh):
// every part is a grid whose points are moved each frame, so an image is resampled only
// once and stays sharp. Two images of the same slot (eye frames, mouth shapes) can be mixed.
const VS = `attribute vec2 pos, src, src2; uniform vec4 view; varying highp vec2 v, v2;
void main(){ v = src; v2 = src2; vec2 q = (pos - view.xy) / view.zw; gl_Position = vec4(q.x * 2.0 - 1.0, 1.0 - q.y * 2.0, 0.0, 1.0); }`;
const FS = `precision highp float; varying highp vec2 v, v2;
uniform sampler2D t0, t1; uniform vec4 r0, r1; uniform float mixv, alpha, px, inside;
vec4 pick(sampler2D t, vec4 r, vec2 at){
  vec2 p = at - r.xy, e = clamp(min(p, r.zw - p) * px + 0.5, 0.0, 1.0);   // soft cut edges
  return texture2D(t, clamp(p / r.zw, 0.0, 1.0), -0.6) * (e.x * e.y);
}
void main(){ 
  vec4 c = pick(t0, r0, v);
  if (inside > 1.5) { c = pick(t1, r1, v2) * c.a; }                       // b alone, cut to the shape of a (highlight, shadow on the face)
  else if (inside > 0.5) { vec4 b = pick(t1, r1, v2); c = vec4(b.rgb * c.a + c.rgb * (1.0 - b.a), c.a); }   // b is seen only through a (iris in the eye)
  else if (mixv > 0.0) c = mix(c, pick(t1, r1, v), mixv);
  gl_FragColor = c * alpha; }`;

export class MeshRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.tex = new Map();
    this.lost = false;
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.tex.clear(); this._init(); });
    const o = { premultipliedAlpha: true, alpha: true, antialias: false, depth: false };
    this.gl = canvas.getContext('webgl2', o);
    this.mips = !!this.gl;
    if (!this.gl) this.gl = canvas.getContext('webgl', o);
    if (this.gl) this._init();
  }
  get ok() { return !!this.gl; }

  _init() {
    const gl = this.gl, pr = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
      const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); gl.attachShader(pr, sh);
    }
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error('WebGL: ' + gl.getProgramInfoLog(pr));
    gl.useProgram(pr);
    this.u = {};
    for (const n of ['view', 't0', 't1', 'r0', 'r1', 'mixv', 'alpha', 'px', 'inside']) this.u[n] = gl.getUniformLocation(pr, n);
    gl.uniform1i(this.u.t0, 0); gl.uniform1i(this.u.t1, 1);
    this.vb = gl.createBuffer(); this.ib = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vb); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ib);
    for (const [i, n] of ['pos', 'src', 'src2'].entries()) {
      const l = gl.getAttribLocation(pr, n);
      gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 24, i * 8);
    }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.grid = '';
  }

  _texture(img) {
    let t = this.tex.get(img);
    if (t) return t;
    const gl = this.gl, max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    let s = img;
    if (Math.max(img.width, img.height) > max) {
      const k = max / Math.max(img.width, img.height);
      s = document.createElement('canvas'); s.width = Math.floor(img.width * k); s.height = Math.floor(img.height * k);
      s.getContext('2d').drawImage(img, 0, 0, s.width, s.height);
    }
    t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, s);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, this.mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    if (this.mips) gl.generateMipmap(gl.TEXTURE_2D);
    this.tex.set(img, t);
    return t;
  }

  // upload everything up front, so the first blink does not stutter
  preload(imgs) { if (!this.lost) for (const im of imgs) this._texture(im); }

  // view: {x, y, w, h} in rig units shown on the canvas
  begin(view, scale) {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform4f(this.u.view, view.x, view.y, view.w, view.h);
    gl.uniform1f(this.u.px, scale);
  }

  // box: [x0, y0, x1, y1]; a, b: {img, x, y} (w, h: stretch to this size); f(x, y, out) writes the moved point
  // out[4], out[5]: the place in the picture, when the grid itself does not run in picture coordinates (a strip along a stroke)
  // inside: b is not mixed with a but laid over it and cut to its shape; 2 = only b, cut to its shape. f then also writes b's own point to out[2], out[3]
  draw(box, nx, ny, a, b, mixv, alpha, f, inside) {
    const gl = this.gl, nv = (nx + 1) * (ny + 1);
    if (!this.buf || this.buf.length < nv * 6) this.buf = new Float32Array(nv * 6);
    const V = this.buf, q = [0, 0, 0, 0, 0, 0];
    let k = 0;
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      const x = box[0] + (box[2] - box[0]) * i / nx, y = box[1] + (box[3] - box[1]) * j / ny;
      q[2] = q[4] = x; q[3] = q[5] = y; f(x, y, q);
      V[k++] = q[0]; V[k++] = q[1]; V[k++] = q[4]; V[k++] = q[5]; V[k++] = q[2]; V[k++] = q[3];
    }
    gl.bufferData(gl.ARRAY_BUFFER, V.subarray(0, k), gl.DYNAMIC_DRAW);
    const key = nx + 'x' + ny;
    if (this.grid !== key) {
      const I = new Uint16Array(nx * ny * 6); let n = 0;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const o = j * (nx + 1) + i;
        I[n++] = o; I[n++] = o + 1; I[n++] = o + nx + 1; I[n++] = o + 1; I[n++] = o + nx + 2; I[n++] = o + nx + 1;
      }
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, I, gl.STATIC_DRAW); this.grid = key;
    }
    const t0 = this._texture(a.img), t1 = b && (inside || mixv > 0) ? this._texture(b.img) : t0;
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, t1);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t0);
    gl.uniform4f(this.u.r0, a.x, a.y, a.w || a.img.width, a.h || a.img.height);
    if (b) gl.uniform4f(this.u.r1, b.x, b.y, b.w || b.img.width, b.h || b.img.height);
    gl.uniform1f(this.u.mixv, b ? mixv : 0);
    gl.uniform1f(this.u.inside, inside && b ? +inside : 0);
    gl.uniform1f(this.u.alpha, alpha);
    gl.drawElements(gl.TRIANGLES, nx * ny * 6, gl.UNSIGNED_SHORT, 0);
  }

  dispose() {
    const x = this.gl && this.gl.getExtension('WEBGL_lose_context');
    this.tex.clear();
    if (x) x.loseContext();
  }
}
