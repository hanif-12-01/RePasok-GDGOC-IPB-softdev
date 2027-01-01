// Dunia kepulauan di three.js. Cahaya dan bayangan sudah ada di tekstur (assets-src/blender/kepulauan.py),
// jadi tidak ada lampu, peta bayangan, atau material berat: sekitar dua puluh gambar per bingkai.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import type { IslandId, Pose, Tone, World } from "./story";

export type PinId = IslandId | "kartuA" | "kartuB";
export type WorldStatus = "loading" | "ready" | "failed";
export type WorldHandle = {
  set: (world: World, focus: Pose | null) => void;
  /** Posisi tiap label dalam pecahan bingkai; dipakai tes. */
  places: () => Record<string, { x: number; y: number }>;
  dispose: () => void;
};

const FOLDER = "/landing/dunia/";
const FOV = 27;
const CRATE = 4; // satu kardus mewakili empat unit
const PER_SHOP = 14;
const TONES: Record<Tone, number> = { aman: 0x1fc7a6, risiko: 0xffb13d, kritis: 0xff5a45, netral: 0xffffff };
const ORDER = ["gudang", "A", "B", "C"] as const;
// pusat x, y dan jari-jari x, y; sama dengan ISLANDS di kepulauan.py
const ISLANDS = [[-4.3, 1.9, 4.7, 3.6], [3.5, -3.9, 2.5, 2.0], [7.3, 1.5, 2.5, 2.0], [2.5, 6.6, 2.2, 1.7], [-7.9, -3.9, 1.15, 1.0], [-1.9, -5.9, 1.0, 0.8]];

/** Titik model Blender (z ke atas) ke three.js (y ke atas). */
const at = (x: number, y: number, z = 0) => new THREE.Vector3(x, z, -y);
const ease = (from: number, to: number, rate: number, dt: number) => to + (from - to) * Math.exp(-rate * dt);
const smooth = (t: number) => t * t * (3 - 2 * t);

const SEA_VERTEX = `
varying vec2 vAt;
void main() {
  vAt = vec2(position.x, -position.z);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SEA_FRAGMENT = `
precision highp float;
varying vec2 vAt;
uniform float uTime;
uniform vec4 uIsland[6];
uniform vec4 uGlow[4];
uniform vec4 uShip[3];

float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float shore(vec2 p, vec4 island) {
  vec2 q = (p - island.xy) / island.zw;
  return (length(q) - 1.0) * min(island.z, island.w);
}

void main() {
  vec2 p = vAt;
  float wobble = (noise(p * 1.1 + uTime * 0.12) - 0.5) * 0.34;
  float d = 99.0, shade = 99.0;
  for (int i = 0; i < 6; i++) {
    d = min(d, shore(p, uIsland[i]));
    shade = min(shade, shore(p - vec2(0.75, 0.8), uIsland[i]));
  }
  float deep = noise(p * 0.22 + 4.0) * 0.5 + noise(p * 0.6 - uTime * 0.05) * 0.16;
  vec3 color = mix(vec3(0.11, 0.66, 0.70), vec3(0.20, 0.75, 0.76), deep);
  color = mix(color, vec3(0.50, 0.90, 0.84), smoothstep(1.7, 0.0, d + wobble) * 0.85);
  color *= 1.0 - 0.20 * smoothstep(0.5, -0.5, shade);

  // garis ombak: dua lingkar buih yang bergerak pelan menuju pantai
  float foam = smoothstep(0.10, 0.03, abs(d + wobble * 0.5 - 0.13));
  float wave = fract(uTime * 0.11 + noise(p * 0.5) * 0.4);
  foam += 0.55 * (1.0 - wave) * wave * 4.0 * smoothstep(0.06, 0.0, abs(d + wobble * 0.6 - mix(1.15, 0.2, wave)));
  // riak tipis di laut lepas
  float ripple = noise(vec2(p.x * 0.9 + uTime * 0.16, p.y * 5.5)) * noise(p * 0.45 + 9.0);
  foam += 0.5 * smoothstep(0.52, 0.60, ripple);

  // buih di belakang kapal yang berjalan, dan bayangan di bawahnya
  for (int i = 0; i < 3; i++) {
    vec2 heading = vec2(cos(uShip[i].z), sin(uShip[i].z));
    vec2 q = p - uShip[i].xy;
    vec2 local = vec2(dot(q, heading), dot(q, vec2(-heading.y, heading.x)));
    float size = i == 2 ? 0.5 : 1.0;
    local /= size;
    color *= 1.0 - 0.28 * smoothstep(1.0, 0.55, length((local - vec2(0.15, 0.1)) / vec2(1.75, 0.72)));
    float behind = -local.x - 0.9;
    float fan = 0.22 + behind * 0.16;
    float trail = smoothstep(0.0, 0.5, behind) * smoothstep(3.6, 0.6, behind);
    foam += uShip[i].w * trail * (0.75 * smoothstep(0.13, 0.02, abs(abs(local.y) - fan)) + 0.35 * smoothstep(fan, 0.0, abs(local.y)) * noise(p * 7.0));
  }
  color = mix(color, vec3(1.0), clamp(foam, 0.0, 1.0) * 0.8);

  // cahaya di air sekeliling pulau yang sedang dibicarakan
  for (int i = 0; i < 4; i++) {
    float near = shore(p, uIsland[i]);
    float pulse = 0.5 + 0.5 * sin(uTime * 2.2 - near * 3.4);
    color = mix(color, uGlow[i].rgb, uGlow[i].a * smoothstep(1.35, 0.05, near) * (0.5 + 0.35 * pulse));
  }

  // tepinya melebur ke latar halaman
  float edge = length((p - vec2(0.2, 0.3)) / vec2(1.16, 1.0));
  gl_FragColor = vec4(color, 1.0 - smoothstep(9.6, 15.5, edge + wobble * 1.6));
  #include <colorspace_fragment>
}`;

const ROUTE_FRAGMENT = `
varying vec2 vUv;
uniform float uTime;
uniform float uShow;
uniform vec3 uColor;
void main() {
  float dash = smoothstep(0.42, 0.5, abs(fract(vUv.x * 11.0 - uTime * 0.7) - 0.5));
  if (vUv.x > uShow || dash > 0.5) discard;
  gl_FragColor = vec4(uColor, 1.0);
  #include <colorspace_fragment>
}`;

/** Bayangan bundar lembut di bawah truk. */
function spot() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const paint = canvas.getContext("2d")!;
  const fade = paint.createRadialGradient(32, 32, 4, 32, 32, 32);
  fade.addColorStop(0, "rgba(10,30,40,.5)");
  fade.addColorStop(1, "rgba(10,30,40,0)");
  paint.fillStyle = fade;
  paint.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

export function mountWorld(
  host: HTMLElement,
  options: {
    onStatus: (status: WorldStatus) => void;
    onPick: (id: IslandId | null) => void;
    /** Elemen HTML yang mengikuti titik di dunia. */
    pin: (id: PinId) => HTMLElement | null;
    /** Kolom tulisan di kiri: pusat gambar digeser ke kanan. */
    wide: () => boolean;
  },
): WorldHandle {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  const canvas = renderer.domElement;
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 120);
  const trash: { dispose: () => void }[] = [];
  const keep = <T extends { dispose: () => void }>(item: T) => (trash.push(item), item);

  const sea = {
    uTime: { value: 0 },
    uIsland: { value: ISLANDS.map((i) => new THREE.Vector4(...(i as [number, number, number, number]))) },
    uGlow: { value: ORDER.map(() => new THREE.Vector4(1, 1, 1, 0)) },
    uShip: { value: [0, 1, 2].map(() => new THREE.Vector4()) },
  };
  const water = new THREE.Mesh(
    keep(new THREE.CircleGeometry(18, 64).rotateX(-Math.PI / 2)),
    keep(new THREE.ShaderMaterial({ uniforms: sea, vertexShader: SEA_VERTEX, fragmentShader: SEA_FRAGMENT, transparent: true })),
  );
  scene.add(water);

  let world: World | null = null;
  let pose: Pose | null = null;
  let disposed = false;
  let frame = 0;
  let visible = true;
  const view = { look: new THREE.Vector3(), halfX: 10, halfY: 7, turn: 0, lift: 33 };
  const pointer = { x: 0, y: 0, tx: 0, ty: 0, drag: 0, spin: 0 };
  const anchors: Partial<Record<string, THREE.Vector3>> = {};
  let width = 1, height = 1;

  const resize = new ResizeObserver(() => {
    width = host.clientWidth || 1;
    height = host.clientHeight || 1;
    renderer.setSize(width, height, false);
  });
  resize.observe(host);
  const watch = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; });
  watch.observe(host);

  // ---------- penunjuk ----------
  const ray = new THREE.Raycaster();
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.5);
  function islandUnder(event: PointerEvent): IslandId | null {
    const box = host.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2), camera);
    const hit = ray.ray.intersectPlane(ground, new THREE.Vector3());
    if (!hit) return null;
    const index = ISLANDS.findIndex(([x, y, rx, ry]) => Math.hypot((hit.x - x) / rx, (-hit.z - y) / ry) < 1);
    return ORDER[index] ?? null;
  }
  let pressed: { x: number; spin: number; moved: boolean } | null = null;
  const onDown = (event: PointerEvent) => {
    pressed = { x: event.clientX, spin: pointer.spin, moved: false };
    host.setPointerCapture(event.pointerId);
  };
  const onMove = (event: PointerEvent) => {
    const box = host.getBoundingClientRect();
    if (pressed) {
      const way = (event.clientX - pressed.x) / box.width;
      if (Math.abs(way) > 0.01) pressed.moved = true;
      pointer.spin = THREE.MathUtils.clamp(pressed.spin - way * 90, -38, 38);
    } else if (event.pointerType === "mouse") {
      pointer.tx = (event.clientX - box.left) / box.width - 0.5;
      pointer.ty = (event.clientY - box.top) / box.height - 0.5;
      host.style.cursor = world?.free && islandUnder(event) ? "pointer" : "grab";
    }
  };
  const onUp = (event: PointerEvent) => {
    if (pressed && !pressed.moved && world?.free) options.onPick(islandUnder(event));
    pressed = null;
  };
  const onLeave = () => { pointer.tx = pointer.ty = 0; };
  const lost = (event: Event) => { event.preventDefault(); options.onStatus("failed"); };
  host.addEventListener("pointerdown", onDown);
  host.addEventListener("pointermove", onMove);
  host.addEventListener("pointerup", onUp);
  host.addEventListener("pointercancel", () => { pressed = null; }, { passive: true });
  host.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("webglcontextlost", lost);

  function aim(dt: number) {
    const goal = pose ?? world!.pose;
    const rate = dt === Infinity ? 1e6 : 2.6;
    const step = dt === Infinity ? 1 : dt;
    view.look.lerp(at(...goal.look), 1 - Math.exp(-rate * step));
    view.halfX = ease(view.halfX, goal.half[0], rate, step);
    view.halfY = ease(view.halfY, goal.half[1], rate, step);
    view.turn = ease(view.turn, goal.turn, rate, step);
    view.lift = ease(view.lift, goal.lift, rate, step);
    if (!pressed) pointer.spin = ease(pointer.spin, 0, 0.9, step);
    pointer.x = ease(pointer.x, pointer.tx, 4, step);
    pointer.y = ease(pointer.y, pointer.ty, 4, step);

    const wide = options.wide();
    const room = wide ? 0.3 : 0.48; // setengah lebar bingkai yang tersedia untuk gambar
    const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const aspect = width / height;
    const distance = Math.max((view.halfX * 0.5) / (room * tan * aspect), (view.halfY * 0.5) / (0.47 * tan));
    const turn = THREE.MathUtils.degToRad(view.turn + pointer.spin + pointer.x * 9);
    const lift = THREE.MathUtils.degToRad(view.lift + pointer.y * 6);
    camera.position.set(
      view.look.x + distance * Math.cos(lift) * Math.sin(turn),
      view.look.y + distance * Math.sin(lift),
      view.look.z + distance * Math.cos(lift) * Math.cos(turn),
    );
    camera.lookAt(view.look);
    camera.aspect = aspect;
    // di ponsel gambarnya turun sedikit supaya kartu di atas toko tidak terpotong
    camera.setViewOffset(width, height, wide ? -width * 0.19 : 0, wide ? 0 : -height * 0.06, width, height);
    camera.updateMatrixWorld();
  }

  const spotOnScreen = new THREE.Vector3();
  const places: Record<string, { x: number; y: number }> = {};
  function put(id: PinId, point: THREE.Vector3) {
    spotOnScreen.copy(point).project(camera);
    const x = (spotOnScreen.x + 1) / 2, y = (1 - spotOnScreen.y) / 2;
    places[id] = { x, y };
    const element = options.pin(id);
    if (element) element.style.transform = `translate3d(${(x * width).toFixed(1)}px, ${(y * height).toFixed(1)}px, 0)`;
  }

  const load = new THREE.TextureLoader();
  const paint = async (name: string) => {
    const map = keep(await load.loadAsync(`${FOLDER}${name}.webp`));
    map.flipY = false;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return keep(new THREE.MeshBasicMaterial({ map }));
  };

  const draco = new DRACOLoader();
  void Promise.all([
    new GLTFLoader().setDRACOLoader(draco).loadAsync(`${FOLDER}kepulauan.glb`),
    paint("gudang"), paint("toko"), paint("gerak"),
  ]).then(([{ scene: model }, landMat, shopMat, moveMat]) => {
    const release = () => model.traverse((part) => {
      if (part instanceof THREE.Mesh) { part.geometry.dispose(); [part.material].flat().forEach((m: THREE.Material) => m.dispose()); }
    });
    if (disposed) return release();
    trash.push({ dispose: release });
    model.updateMatrixWorld(true);
    const spots: Record<string, THREE.Vector3> = {};
    const meshes: Record<string, THREE.Mesh> = {};
    model.traverse((part) => {
      if (part instanceof THREE.Mesh) meshes[part.name] = part;
      else spots[part.name] = part.getWorldPosition(new THREE.Vector3());
    });
    meshes.gudang.material = landMat;
    meshes.toko.material = shopMat;
    scene.add(meshes.gudang, meshes.toko);
    for (const id of ORDER) anchors[id] = spots[`label_${id}`];

    // dua kapal (satu untuk tiap toko), perahu, truk, awan: satu bentuk dipakai bersama
    const copy = (name: string) => {
      const { geometry, position, scale, quaternion } = meshes[name];
      const inner = new THREE.Mesh(geometry, moveMat);
      inner.position.copy(position); inner.scale.copy(scale); inner.quaternion.copy(quaternion);
      const group = new THREE.Group();
      group.add(inner);
      scene.add(group);
      return group;
    };
    const ships = { A: copy("Kapal"), B: copy("Kapal") };
    const boat = copy("Jukung");
    const truck = copy("Truk");
    const clouds = ([["AwanA", -7.5, 7.6, 4.2, 1.15], ["AwanB", 6.4, 9.2, 4.4, 1.3], ["AwanA", 9.8, 5.6, 3.9, 0.8], ["AwanB", -1.4, 9.4, 4.9, 0.9]] as const).map(
      ([name, x, y, z, size], i) => {
        const cloud = copy(name);
        cloud.position.copy(at(x, y, z));
        cloud.scale.setScalar(size);
        return { cloud, x, size, phase: i * 1.7 };
      },
    );
    const shadow = new THREE.Mesh(
      keep(new THREE.PlaneGeometry(1.5, 0.8).rotateX(-Math.PI / 2)),
      keep(new THREE.MeshBasicMaterial({ map: keep(spot()), transparent: true, depthWrite: false })),
    );
    scene.add(shadow);

    const loop = new THREE.CatmullRomCurve3(
      [[1.5, 1.25], [1.55, -0.9], [0.5, -2.9], [-0.62, -4.45], [0.2, -6.6], [3.2, -7.2], [6.5, -6.3], [7.1, -3.7], [5.3, -1.45], [3.3, -0.75], [2.7, 0.9], [2.55, 2.9], [1.75, 3.3]].map(([x, y]) => at(x, y)),
      true, "centripetal",
    );
    const toB = new THREE.CatmullRomCurve3([[2.8, 2.95], [2.75, 1.9], [2.85, 0.9], [3.16, -0.12]].map(([x, y]) => at(x, y)), false, "centripetal");
    // letak dermaga A di lintasan keliling
    let dockA = 0, nearest = 99;
    for (let i = 0; i <= 200; i++) {
      const gap = loop.getPointAt(i / 400).distanceTo(spots.dermaga_A);
      if (gap < nearest) [nearest, dockA] = [gap, i / 400];
    }
    const sail = { A: 0.02, B: 0 };

    // rute: garis putus-putus yang melengkung dari gudang ke toko
    const routes = (["A", "B", "C"] as const).map((id) => {
      const from = spots.label_gudang.clone().setY(2.3), to = spots[`label_${id}`].clone().setY(1.75);
      const middle = from.clone().lerp(to, 0.5).setY(4.4);
      const uniforms = { uTime: sea.uTime, uShow: { value: 0 }, uColor: { value: new THREE.Color(0x0b7a6c) } };
      const line = new THREE.Mesh(
        keep(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(from, middle, to), 60, 0.045, 7)),
        keep(new THREE.ShaderMaterial({
          uniforms, fragmentShader: ROUTE_FRAGMENT,
          vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        })),
      );
      scene.add(line);
      return { id, line, show: uniforms.uShow };
    });

    // kardus: jumlahnya mengikuti stok
    const crates = new THREE.InstancedMesh(meshes.Kardus.geometry, moveMat, PER_SHOP * 3);
    crates.frustumCulled = false;
    keep(crates);
    scene.add(crates);
    const crateBase = new THREE.Matrix4().compose(meshes.Kardus.position, meshes.Kardus.quaternion, meshes.Kardus.scale);
    const piles = (["A", "B", "C"] as const).flatMap((id) =>
      Array.from({ length: PER_SHOP }, (_, i) => ({ id, i, spot: spots[`kardus_${id}_${String(i).padStart(2, "0")}`], size: 0 })));
    const plain = new THREE.Color(1, 1, 1), extra = new THREE.Color(1, 0.72, 0.5);
    piles.forEach((pile, i) => crates.setColorAt(i, pile.i >= 10 ? extra : plain));
    const matrix = new THREE.Matrix4(), turned = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), size = new THREE.Vector3(), place = new THREE.Vector3();

    const glow = ORDER.map(() => ({ color: new THREE.Color(1, 1, 1), level: 0 }));
    let swap = 0, other = 0;
    const lane = { from: spots.jalan_0, to: spots.jalan_1 };

    const settle = (dt: number, time: number) => {
      const now = world!;
      const quick = dt === Infinity;
      const step = quick ? 1 : dt;
      const pull = (rate: number) => (quick ? 1e6 : rate);

      // kapal
      if (now.free) sail.A += (quick ? 0 : step) * 0.016;
      else {
        const goal = Math.round(sail.A - (now.arrived.A ? dockA : 0)) + (now.arrived.A ? dockA : 0);
        sail.A = quick ? goal : sail.A + THREE.MathUtils.clamp((goal - sail.A) * 2.2, -0.24, 0.24) * step;
      }
      const goalB = now.arrived.B ? 1 : 0;
      sail.B = quick ? goalB : sail.B + THREE.MathUtils.clamp((goalB - sail.B) * 2.4, -0.8, 0.8) * step;
      other = ease(other, now.free ? 0 : 1, pull(4), step);
      (["A", "B"] as const).forEach((id, i) => {
        const curve = id === "A" ? loop : toB;
        const u = id === "A" ? ((sail.A % 1) + 1) % 1 : THREE.MathUtils.clamp(sail.B, 0, 1);
        const ship = ships[id];
        const before = ship.position.clone();
        ship.position.copy(curve.getPointAt(u));
        const moved = quick ? 0 : before.setY(0).distanceTo(ship.position) / Math.max(step, 0.001);
        const way = curve.getTangentAt(u);
        const heading = Math.atan2(-way.z, way.x);
        ship.position.y = 0.03 + Math.sin(time * 1.5 + i * 2) * 0.035;
        ship.rotation.set(Math.sin(time * 1.2 + i) * 0.014, heading, Math.sin(time * 1.5 + i) * 0.012);
        ship.scale.setScalar(0.8 * (id === "B" ? Math.max(other, 0.001) : 1));
        sea.uShip.value[i].set(ship.position.x, -ship.position.z, heading, ease(sea.uShip.value[i].w, Math.min(moved * 1.3, 1), 3, step));
        if (id === "B" && other < 0.05) sea.uShip.value[i].set(99, 99, 0, 0);
      });

      const swing = time * 0.13;
      boat.position.copy(at(-4.9 + 1.75 * Math.cos(swing), -4.1 + 0.85 * Math.sin(swing), 0.02 + 0.025 * Math.sin(time * 1.9)));
      const boatWay = Math.atan2(0.85 * Math.cos(swing), -1.75 * Math.sin(swing));
      boat.rotation.set(0.05 * Math.sin(time * 1.3), boatWay, 0);
      sea.uShip.value[2].set(boat.position.x, -boat.position.z, boatWay, 0.55);

      // truk: dua lajur dengan putaran di ujungnya
      const straight = lane.to.x - lane.from.x - 0.9, bend = 0.19, lap = 2 * straight + 2 * Math.PI * bend;
      let s = (time * 0.62) % lap;
      let tx: number, tz: number, tr: number;
      if (s < straight) [tx, tz, tr] = [s, bend, 0];
      else if ((s -= straight) < Math.PI * bend) [tx, tz, tr] = [straight + bend * Math.sin(s / bend), bend * Math.cos(s / bend), s / bend];
      else if ((s -= Math.PI * bend) < straight) [tx, tz, tr] = [straight - s, -bend, Math.PI];
      else { s -= straight; [tx, tz, tr] = [-bend * Math.sin(s / bend), -bend * Math.cos(s / bend), Math.PI + s / bend]; }
      truck.position.set(lane.from.x + 0.45 + tx, lane.from.y, lane.from.z + tz);
      truck.rotation.y = tr;
      shadow.position.copy(truck.position).setY(truck.position.y + 0.012);
      shadow.rotation.y = tr;

      for (const { cloud, x, size, phase } of clouds) {
        cloud.position.x = x + Math.sin(time * 0.09 + phase) * 0.9;
        cloud.scale.setScalar(size * (1 + 0.02 * Math.sin(time * 0.5 + phase)));
      }

      for (const { id, line, show } of routes) {
        show.value = ease(show.value, now.routes.includes(id) ? 1.01 : 0, pull(3.2), step);
        line.visible = show.value > 0.01;
      }

      const count = { A: 0, B: 0, C: 0 };
      piles.forEach((pile, i) => {
        const wanted = pile.i < Math.ceil(now.stock[pile.id] / CRATE) ? 1 : 0;
        count[pile.id] += wanted;
        pile.size = quick ? wanted : ease(pile.size, wanted, 6 + (pile.i % 4), step);
        const shown = Math.max(pile.size, 0.0001);
        turned.setFromAxisAngle(up, 0.24 + ((pile.i * 37) % 9) * 0.014 - (pile.id === "B" ? 0.13 : 0));
        place.copy(pile.spot).setY(pile.spot.y + (1 - pile.size) * 0.5 * wanted);
        matrix.compose(place, turned, size.setScalar(shown)).multiply(crateBase);
        crates.setMatrixAt(i, matrix);
      });
      crates.instanceMatrix.needsUpdate = true;
      host.dataset.kardus = `A:${count.A} B:${count.B}`;
      host.dataset.kapal = `A:${sail.A.toFixed(2)} B:${sail.B.toFixed(2)}`;

      ORDER.forEach((id, i) => {
        const tone = now.glow[id];
        if (tone) glow[i].color.lerp(new THREE.Color(TONES[tone]), 1 - Math.exp(-pull(5) * step));
        glow[i].level = ease(glow[i].level, tone ? 0.78 : 0, pull(4), step);
        sea.uGlow.value[i].set(glow[i].color.r, glow[i].color.g, glow[i].color.b, glow[i].level);
      });

      aim(dt);
      for (const id of ORDER) put(id, anchors[id]!);
      // kartu tanggal terbang melengkung ke toko pasangannya, yang satu di atas yang lain
      swap = quick ? Number(now.swapped) : swap + THREE.MathUtils.clamp(Number(now.swapped) - swap, -step * 0.85, step * 0.85);
      const t = smooth(swap), arc = Math.sin(Math.PI * t);
      put("kartuA", place.lerpVectors(anchors.A!, anchors.B!, t).setY(anchors.A!.y + arc * 1.9));
      put("kartuB", place.lerpVectors(anchors.B!, anchors.A!, t).setY(anchors.B!.y + arc * 0.55));
    };

    let last = 0, clock = 0;
    const draw = (stamp: number) => {
      if (disposed) return;
      frame = requestAnimationFrame(draw);
      const dt = Math.min((stamp - last) / 1000, 0.05);
      last = stamp;
      if (!world || !visible || document.hidden) return;
      clock += dt;
      sea.uTime.value = clock;
      settle(dt, clock);
      renderer.render(scene, camera);
    };
    const begin = () => {
      if (disposed) return;
      if (!world) { frame = requestAnimationFrame(begin); return; }
      settle(Infinity, 3);
      clock = 3;
      renderer.render(scene, camera);
      options.onStatus("ready");
      frame = requestAnimationFrame((stamp) => { last = stamp; draw(stamp); });
    };
    begin();
  }).catch(() => { if (!disposed) options.onStatus("failed"); }).finally(() => draco.dispose());

  return {
    set(next, focus) {
      world = next;
      pose = focus;
    },
    places: () => places,
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      resize.disconnect();
      watch.disconnect();
      host.removeEventListener("pointerdown", onDown);
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerup", onUp);
      host.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("webglcontextlost", lost);
      for (const item of trash) item.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
