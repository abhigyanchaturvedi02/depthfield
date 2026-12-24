import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Fill } from "./book";
import type { Market } from "./market";

/** Price levels across, and moments in time going back. */
const COLS = 132;
const ROWS = 150;
const CELL = 0.34;
const DOTS = 500;

const vertex = /* glsl */ `
  uniform sampler2D depth; uniform float lift; uniform float slide;
  varying float vHeight; varying float vSide; varying float vAge; varying vec3 vWorld;
  float at(vec2 p) { return texture2D(depth, p).r; }
  void main() {
    vec2 c = vec2(1.0 / ${COLS}.0, 0.0);
    // A light blur across price turns single levels into ridges without moving them.
    vec4 cell = texture2D(depth, uv);
    float h = cell.r * 0.5 + (at(uv + c) + at(uv - c)) * 0.25;
    vec3 p = vec3(position.x, h * lift, position.z - slide);
    vHeight = h; vSide = cell.g; vAge = uv.y;
    vec4 w = modelMatrix * vec4(p, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const fragment = /* glsl */ `
  uniform vec3 bid; uniform vec3 ask; uniform vec3 ground; uniform vec3 back; uniform float glow;
  varying float vHeight; varying float vSide; varying float vAge; varying vec3 vWorld;
  void main() {
    vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
    if (n.y < 0.0) n = -n;
    float light = 0.5 + 0.6 * max(0.0, dot(n, normalize(vec3(-0.45, 0.8, 0.5))));
    vec3 side = mix(bid, ask, smoothstep(0.4, 0.6, vSide));
    vec3 c = mix(ground, side, smoothstep(0.015, 0.34, vHeight)) * light;
    c += side * glow * smoothstep(0.45, 1.0, vHeight);
    c = mix(c, back, smoothstep(0.45, 1.0, vAge));
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }`;

export type ViewName = "fly" | "above" | "front";
const VIEWS: Record<ViewName, { from: [number, number, number]; to: [number, number, number] }> = {
  fly: { from: [-15, 15, 26], to: [0, 3.4, -5] },
  above: { from: [0, 47, -14.9], to: [0, 0, -15] },
  front: { from: [0, 6, 24], to: [0, 2.2, 0] },
};

export interface Label { text: string; x: number; y: number; show: boolean }

export class Scene {
  /** Price at the middle column. */
  centre: number;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
  private controls: OrbitControls;
  private data = new Float32Array(COLS * ROWS * 4);
  private texture: THREE.DataTexture;
  private material: THREE.ShaderMaterial;
  private dots: THREE.InstancedMesh;
  private trades: { price: number; row: number; size: number; buy: boolean }[] = [];
  private row = 0;
  private peak = 160;
  private goal: { from: THREE.Vector3; to: THREE.Vector3 } | null = null;
  private colours = { buy: new THREE.Color(), sell: new THREE.Color() };
  private calm: boolean;

  constructor(canvas: HTMLCanvasElement, market: Market, calm: boolean) {
    this.calm = calm;
    this.centre = Math.round(market.mid);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.texture = new THREE.DataTexture(this.data, COLS, ROWS, THREE.RGBAFormat, THREE.FloatType);
    this.texture.magFilter = this.texture.minFilter = THREE.NearestFilter;

    const g = new THREE.PlaneGeometry((COLS - 1) * CELL, (ROWS - 1) * CELL, COLS - 1, ROWS - 1);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const i = r * COLS + c;
      pos.setXYZ(i, (c - (COLS - 1) / 2) * CELL, 0, -r * CELL);
      uv.setXY(i, (c + 0.5) / COLS, (r + 0.5) / ROWS);
    }
    this.material = new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, side: THREE.DoubleSide, uniforms: { depth: { value: this.texture }, lift: { value: 7.2 }, slide: { value: 0 }, glow: { value: 0.3 }, bid: { value: new THREE.Color() }, ask: { value: new THREE.Color() }, ground: { value: new THREE.Color() }, back: { value: new THREE.Color() } } });
    const land = new THREE.Mesh(g, this.material);
    land.frustumCulled = false;
    this.scene.add(land);

    this.dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 12, 8), new THREE.MeshBasicMaterial(), DOTS);
    this.dots.frustumCulled = false;
    this.dots.count = 0;
    this.scene.add(this.dots);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = !calm;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 70;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.06;
    // One finger scrolls the page on a phone. Two fingers move the camera.
    this.controls.touches = { ONE: null as unknown as THREE.TOUCH, TWO: THREE.TOUCH.DOLLY_ROTATE };
    canvas.style.touchAction = "pan-y";
    this.controls.enableZoom = matchMedia("(pointer: fine)").matches;
    this.controls.addEventListener("start", () => { this.goal = null; });
    this.camera.position.set(...VIEWS.fly.from);
    this.controls.target.set(...VIEWS.fly.to);
  }

  theme(css: CSSStyleDeclaration) {
    const c = (name: string) => new THREE.Color(css.getPropertyValue(name).trim());
    const u = this.material.uniforms;
    u.bid.value = c("--buy"); u.ask.value = c("--sell"); u.ground.value = c("--ground"); u.back.value = c("--sky");
    this.scene.background = c("--sky");
    this.colours.buy = c("--buy-dot"); this.colours.sell = c("--sell-dot");
    this.paintDots();
  }

  view(name: ViewName, now = this.calm) {
    const v = VIEWS[name];
    const from = new THREE.Vector3(...v.from);
    // Tall, narrow screens need to stand further back to see the same width.
    if (this.camera.aspect < 1) from.sub(new THREE.Vector3(...v.to)).multiplyScalar(Math.min(2, 0.95 + 0.42 / this.camera.aspect)).add(new THREE.Vector3(...v.to));
    this.goal = { from, to: new THREE.Vector3(...v.to) };
    if (now) { this.camera.position.copy(from); this.controls.target.copy(this.goal.to); this.goal = null; }
  }

  /** Adds the current book as the newest row and slides history back by one. */
  push(m: Market, fills: Fill[]) {
    const drift = Math.round(m.mid) - this.centre;
    if (Math.abs(drift) > 14) this.shift(Math.sign(drift) * 7);
    const d = this.data;
    d.copyWithin(COLS * 4, 0, COLS * (ROWS - 1) * 4);
    const mid = m.mid;
    let top = 0;
    for (let c = 0; c < COLS; c++) {
      const price = this.centre + c - COLS / 2;
      const q = price <= 0 ? 0 : m.book.depthAt("buy", price) || m.book.depthAt("sell", price);
      top = Math.max(top, q);
      d[c * 4] = Math.min(1.15, Math.sqrt(q / this.peak));
      d[c * 4 + 1] = price > mid ? 1 : 0;
    }
    this.peak += (Math.max(130, top) - this.peak) * 0.02;
    this.row++;
    const by = new Map<string, { price: number; size: number; buy: boolean }>();
    for (const f of fills) { const k = `${f.price}${f.takerSide}`; const t = by.get(k); if (t) t.size += f.qty; else by.set(k, { price: f.price, size: f.qty, buy: f.takerSide === "buy" }); }
    for (const t of by.values()) this.trades.push({ ...t, row: this.row });
    this.trades = this.trades.filter((t) => this.row - t.row < ROWS * 0.6).slice(-DOTS);
    this.texture.needsUpdate = true;
    this.paintDots();
  }

  private shift(by: number) {
    this.centre += by;
    const n = COLS * 4;
    for (let r = 0; r < ROWS; r++) {
      const s = r * n;
      if (by > 0) { this.data.copyWithin(s, s + by * 4, s + n); this.data.fill(0, s + n - by * 4, s + n); for (let c = COLS - by; c < COLS; c++) this.data[s + c * 4 + 1] = 1; }
      else { this.data.copyWithin(s - by * 4, s, s + n + by * 4); this.data.fill(0, s, s - by * 4); }
    }
  }

  private paintDots() {
    const m = new THREE.Matrix4();
    this.trades.forEach((t, i) => {
      const s = 0.55 + Math.min(1.5, Math.sqrt(t.size) / 9);
      m.makeScale(s, s, s).setPosition(this.x(t.price), 0.55, -(this.row - t.row) * CELL);
      this.dots.setMatrixAt(i, m);
      this.dots.setColorAt(i, t.buy ? this.colours.buy : this.colours.sell);
    });
    this.dots.count = this.trades.length;
    this.dots.instanceMatrix.needsUpdate = true;
    if (this.dots.instanceColor) this.dots.instanceColor.needsUpdate = true;
  }
  private x(price: number) { return (price - this.centre + 0.5) * CELL; }

  resize(w: number, h: number) { this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }

  /** `part` is how far we are towards the next step, which keeps the ground moving smoothly between steps. */
  draw(part: number) {
    const slide = this.calm ? 0 : part * CELL;
    this.material.uniforms.slide.value = slide;
    this.dots.position.z = -slide;
    if (this.goal) {
      this.camera.position.lerp(this.goal.from, 0.07);
      this.controls.target.lerp(this.goal.to, 0.07);
      if (this.camera.position.distanceTo(this.goal.from) < 0.05) this.goal = null;
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  labels(w: number, h: number, format: (price: number) => string): Label[] {
    const v = new THREE.Vector3();
    const every = w < 620 ? 30 : 20;
    const first = Math.ceil((this.centre - COLS / 2 + 4) / every) * every;
    return Array.from({ length: 7 }, (_, i) => {
      const price = first + i * every;
      v.set(this.x(price), 0, 1.1).project(this.camera);
      return { text: format(price), x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, show: v.z < 1 && Math.abs(v.x) < 0.96 && Math.abs(v.y) < 0.97 && price < this.centre + COLS / 2 - 3 };
    });
  }

  dispose() { this.controls.dispose(); this.texture.dispose(); this.material.dispose(); this.dots.dispose(); this.renderer.dispose(); }
}
