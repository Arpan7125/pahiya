import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// Roads lie on multiples of this. An auto drives one closed loop of them, from waiting person to waiting person.
const BLOCK = 8;
const ROAD = 2.3;
const LANE = 0.5; // traffic keeps left
const TURN = 1.7;
const LOOP = [[-8, 8], [0, 8], [0, 0], [8, 0], [8, 8], [16, 8], [16, -8], [-8, -8]];
const STEPS = 900;
const SPEED = 3.4;
const TRIP = 17;
const WAIT = 2.6;
const METRES = 11; // one unit of this toy city, for the label

const INK = '#14211b';
const YELLOW = '#f8c600';

/** The loop as evenly spaced points, with round corners, shifted into the left lane. */
function drive() {
  const path = new THREE.CurvePath();
  const corners = LOOP.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const towards = (from, to) => from.clone().add(to.clone().sub(from).setLength(TURN));
  corners.forEach((corner, i) => {
    const before = corners[(i + corners.length - 1) % corners.length];
    const after = corners[(i + 1) % corners.length];
    const out = towards(corner, after);
    path.add(new THREE.QuadraticBezierCurve3(towards(corner, before), corner, out));
    path.add(new THREE.LineCurve3(out, towards(after, corner)));
  });
  const length = path.getLength();
  const points = Array.from({ length: STEPS }, (_, i) => path.getPointAt(i / STEPS));
  const ways = points.map((_, i) => points[(i + 1) % STEPS].clone().sub(points[(i + STEPS - 1) % STEPS]).normalize());
  points.forEach((point, i) => { point.x += ways[i].z * LANE; point.z -= ways[i].x * LANE; });
  return { points, ways, length };
}

function slab(outline, width, colour) {
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: width, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 3 });
  geometry.translate(0, 0, -width / 2);
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: colour, roughness: 0.5 }));
}

function part(geometry, colour, x, y, z, options) {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: colour, roughness: 0.6, ...options }));
  mesh.position.set(x, y, z);
  return mesh;
}

function person(shirt) {
  const figure = new THREE.Group();
  figure.add(
    part(new THREE.CapsuleGeometry(0.13, 0.34, 4, 12), shirt, 0, 0.5, 0),
    part(new THREE.CylinderGeometry(0.1, 0.08, 0.34, 10), INK, 0, 0.18, 0),
    part(new THREE.SphereGeometry(0.12, 16, 12), '#7a4a2c', 0, 0.9, 0),
  );
  return figure;
}

/** A three-wheeler, facing +x. */
function autoRickshaw() {
  const auto = new THREE.Group();
  const body = new THREE.Group();
  const green = '#0b7a4b';
  body.add(
    slab([[-1.05, 0.3], [1.05, 0.3], [1, 0.62], [0.74, 0.98], [0.5, 0.98], [0.45, 0.56], [-0.5, 0.56], [-0.5, 0.95], [-1.08, 0.95]], 0.98, green),
    slab([[-1.1, 0.99], [-1.13, 1.42], [-0.95, 1.58], [0.5, 1.58], [0.64, 1.47], [0.5, 1.42], [-0.5, 1.42], [-0.5, 0.99]], 1, YELLOW),
    part(new THREE.BoxGeometry(0.34, 0.3, 0.86), INK, -0.3, 0.72, 0),
    part(new THREE.BoxGeometry(2, 0.05, 1.08), '#f4f6f5', -0.03, 0.66, 0),
  );
  for (const side of [-0.46, 0.46]) {
    const pillar = part(new THREE.BoxGeometry(0.05, 0.5, 0.05), INK, 0.64, 1.22, side);
    pillar.rotation.z = 0.24;
    body.add(pillar);
  }
  const glass = part(new THREE.PlaneGeometry(0.9, 0.48), '#dff1ee', 0.65, 1.22, 0, { transparent: true, opacity: 0.42, roughness: 0.1, side: THREE.DoubleSide });
  glass.rotation.set(0, Math.PI / 2, 0);
  const lamp = part(new THREE.SphereGeometry(0.1, 16, 12), '#fff7d1', 0.98, 0.72, 0, { emissive: '#fff1b0', emissiveIntensity: 0.9 });
  const driver = person('#b98d4f');
  driver.position.set(0.18, 0.3, 0);
  driver.scale.setScalar(0.95);
  body.add(glass, lamp, driver);

  const wheels = [[0.78, 0], [-0.66, 0.5], [-0.66, -0.5]].map(([x, z]) => {
    const wheel = new THREE.Group();
    const tyre = part(new THREE.CylinderGeometry(0.27, 0.27, 0.15, 24).rotateX(Math.PI / 2), '#1d1f1e', 0, 0, 0);
    const hub = part(new THREE.CylinderGeometry(0.13, 0.13, 0.17, 6).rotateX(Math.PI / 2), '#e9eceb', 0, 0, 0);
    wheel.add(tyre, hub);
    wheel.position.set(x, 0.27, z);
    auto.add(wheel);
    return wheel;
  });
  auto.add(body);
  return { auto, body, wheels };
}

/** Same town on every visit. */
function dice(seed) {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

function town(scene) {
  const roll = dice(41);
  const road = new THREE.MeshStandardMaterial({ color: '#2a332e', roughness: 0.95 });
  const paint = new THREE.MeshBasicMaterial({ color: '#f6f1dc' });
  for (let at = -40; at <= 40; at += BLOCK) {
    for (const along of [0, 1]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(along ? ROAD : 96, along ? 96 : ROAD).rotateX(-Math.PI / 2), road);
      strip.position.set(along ? at : 0, along ? 0.012 : 0.01, along ? 0 : at);
      strip.receiveShadow = true;
      scene.add(strip);
    }
  }
  const dashes = [];
  for (let at = -40; at <= 40; at += BLOCK) {
    for (let d = -40; d <= 40; d += 1) {
      const from = Math.abs(((d % BLOCK) + BLOCK) % BLOCK);
      if (from >= 2 && from <= 6) dashes.push([d, at, 0], [at, d, Math.PI / 2]);
    }
  }
  const lines = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.5, 0.06).rotateX(-Math.PI / 2), paint, dashes.length);
  const place = new THREE.Object3D();
  dashes.forEach(([x, z, turn], i) => {
    place.position.set(x, 0.02, z);
    place.rotation.y = turn;
    place.updateMatrix();
    lines.setMatrixAt(i, place.matrix);
  });
  scene.add(lines);

  const houses = [];
  const windows = [];
  const tanks = [];
  const trees = [];
  for (let bx = -36; bx <= 36; bx += BLOCK) {
    for (let bz = -36; bz <= 36; bz += BLOCK) {
      const park = (bx === 4 && bz === 4) || roll() < 0.12;
      for (const [qx, qz] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) {
        const x = bx + qx;
        const z = bz + qz;
        if (park || roll() < 0.16) {
          for (let i = 0; i < 3; i += 1) trees.push([x + (roll() - 0.5) * 1.7, z + (roll() - 0.5) * 1.7, 0.7 + roll() * 0.5]);
          continue;
        }
        // Low in front of the camera, so the auto is never hidden for long.
        const tall = 1.1 + roll() * (bz > 0 ? 1.1 : 3.2);
        const wide = 1.9 + roll() * 0.4;
        const deep = 1.9 + roll() * 0.4;
        houses.push([x, z, wide, tall, deep, roll()]);
        for (let y = 0.6; y < tall - 0.3; y += 0.62) {
          for (const shift of [-0.55, 0, 0.55]) {
            windows.push([x + shift, y, z + deep / 2 + 0.005, 0], [x + wide / 2 + 0.005, y, z + shift, Math.PI / 2]);
          }
        }
        if (roll() < 0.55) tanks.push([x + (roll() - 0.5), tall, z + (roll() - 0.5)]);
      }
    }
  }
  const many = (geometry, material, list, set, shadow = true) => {
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    list.forEach((item, i) => {
      place.rotation.set(0, 0, 0);
      place.scale.set(1, 1, 1);
      set(item, i, mesh);
      place.updateMatrix();
      mesh.setMatrixAt(i, place.matrix);
    });
    mesh.castShadow = shadow;
    mesh.receiveShadow = shadow;
    scene.add(mesh);
  };
  const shades = ['#ffd83d', '#fbcb14', '#ffe27a', '#f3bd00', '#fff1bd'].map((shade) => new THREE.Color(shade));
  many(new RoundedBoxGeometry(1, 1, 1, 3, 0.05), new THREE.MeshStandardMaterial({ roughness: 0.85 }), houses, ([x, z, w, h, d, tone], i, mesh) => {
    place.position.set(x, h / 2, z);
    place.scale.set(w, h, d);
    mesh.setColorAt(i, shades[Math.floor(tone * shades.length)]);
  });
  many(new THREE.PlaneGeometry(0.3, 0.34), new THREE.MeshStandardMaterial({ color: '#a87800', roughness: 0.4 }), windows, ([x, y, z, turn]) => {
    place.position.set(x, y, z);
    place.rotation.y = turn;
  }, false);
  many(new THREE.CylinderGeometry(0.24, 0.26, 0.42, 20), new THREE.MeshStandardMaterial({ color: '#26302b', roughness: 0.6 }), tanks, ([x, y, z]) => place.position.set(x, y + 0.21, z));
  many(new THREE.IcosahedronGeometry(0.5, 2), new THREE.MeshStandardMaterial({ color: '#0f8a56', roughness: 0.9 }), trees, ([x, z, s]) => {
    place.position.set(x, 0.55 * s + 0.15, z);
    place.scale.set(s, s * 1.15, s);
  });
}

/**
 * Draws the town into `container`. `onPlace` gets where the auto is on screen and how far it still has to come.
 * `still` draws one picture only, for people who asked for less motion.
 * `onLost` says when the graphics card drops the picture (true) and when it is back (false).
 */
export function createCity(container, { still = false, onPlace, onLost } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(YELLOW, 46, 78);
  const sun = new THREE.DirectionalLight('#fff3d6', 2.6);
  sun.position.set(-16, 26, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 80 });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, new THREE.HemisphereLight('#ffffff', '#f2b900', 1.9));

  // The ground is the page itself. Only the shadows are drawn on it.
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(140, 140).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ color: '#7a5600', opacity: 0.34 }));
  ground.receiveShadow = true;
  scene.add(ground);
  town(scene);

  const { points, ways, length } = drive();
  const step = length / STEPS;

  // The way still to go. Two laps long, so the part shown never has to wrap round.
  const edge = new Float32Array(STEPS * 2 * 6);
  const faces = [];
  for (let i = 0; i < STEPS * 2; i += 1) {
    const point = points[i % STEPS];
    const way = ways[i % STEPS];
    edge.set([point.x + way.z * 0.17, 0.04, point.z - way.x * 0.17, point.x - way.z * 0.17, 0.04, point.z + way.x * 0.17], i * 6);
    if (i) faces.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
  }
  const line = new THREE.BufferGeometry();
  line.setAttribute('position', new THREE.BufferAttribute(edge, 3));
  line.setIndex(faces);
  const route = new THREE.Mesh(line, new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide }));
  route.frustumCulled = false;
  scene.add(route);

  const { auto, body, wheels } = autoRickshaw();
  auto.scale.setScalar(1.25);
  const rider = person('#d8452e');
  const pin = new THREE.Group();
  const head = part(new THREE.SphereGeometry(0.42, 28, 20), '#d8452e', 0, 1.15, 0, { roughness: 0.35 });
  const tip = part(new THREE.ConeGeometry(0.37, 0.85, 28).rotateX(Math.PI), '#d8452e', 0, 0.56, 0, { roughness: 0.35 });
  const eye = part(new THREE.SphereGeometry(0.2, 20, 16), '#ffffff', 0, 1.24, 0.28);
  pin.add(head, tip, eye);
  scene.add(auto, rider, pin);
  for (const group of [auto, rider, pin]) group.traverse((item) => { item.castShadow = Boolean(item.isMesh); });

  const camera = new THREE.PerspectiveCamera(26, 1, 1, 140);
  const pointer = { x: 0, y: 0 };
  const eased = { x: 0, y: 0 };
  const spot = new THREE.Vector3();
  let done = still ? 14 : 5; // distance driven
  let stop = done + TRIP * 0.8;
  let waited = 0;
  let clock = 0;
  let last = 0;
  let frame = 0;
  let paused = false;
  let gone = false;
  let wide = true;

  function draw() {
    const index = (done / step) % STEPS;
    const at = Math.floor(index);
    const point = points[at].clone().lerp(points[(at + 1) % STEPS], index - at);
    const way = ways[at];
    const ahead = ways[(at + 12) % STEPS];
    auto.position.copy(point);
    auto.rotation.y = Math.atan2(-way.z, way.x);
    body.rotation.x = (way.x * ahead.z - way.z * ahead.x) * 0.16; // leans out of a bend
    body.position.y = waited ? 0 : Math.sin(clock * 19) * 0.008;
    wheels.forEach((wheel) => { wheel.rotation.z = -done / 0.34; });

    const end = Math.round(stop / step);
    const place = points[end % STEPS];
    const side = ways[end % STEPS];
    rider.position.set(place.x + side.z * 1.05, 0.02, place.z - side.x * 1.05);
    pin.position.set(rider.position.x, 1.35 + Math.sin(clock * 2.4) * 0.09, rider.position.z);
    rider.visible = !waited || waited < WAIT * 0.5;
    pin.visible = rider.visible;

    const first = Math.floor(index);
    const count = Math.max(0, Math.round((stop - done) / step));
    line.setDrawRange(first * 6, count * 6);

    camera.position.set(17 + eased.x * 2.2, 27 - eased.y * 1.6, 33);
    camera.lookAt(4, 0, 0);
    renderer.render(scene, camera);

    spot.copy(point).setY(2.7).project(camera);
    onPlace?.({
      x: (spot.x + 1) / 2 * container.clientWidth,
      y: (1 - spot.y) / 2 * container.clientHeight,
      metres: waited ? 0 : Math.ceil(((stop - done) * METRES) / 10) * 10,
    });
  }

  function tick(now) {
    frame = requestAnimationFrame(tick);
    const passed = Math.min((now - last) / 1000, 0.05);
    last = now;
    clock += passed;
    eased.x += (pointer.x - eased.x) * passed * 2.5;
    eased.y += (pointer.y - eased.y) * passed * 2.5;
    const left = stop - done;
    if (left > 0.02) {
      done += Math.min(left, passed * SPEED * Math.min(1, 0.12 + left / 2.2));
    } else {
      waited += passed;
      if (waited > WAIT) {
        waited = 0;
        done %= length;
        stop = done + TRIP;
      }
    }
    draw();
  }

  const go = () => {
    cancelAnimationFrame(frame);
    if (still || paused || gone || lost || document.hidden) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };

  function resize() {
    const { clientWidth: w, clientHeight: h } = container;
    if (!w || !h) return;
    wide = window.innerWidth > 1150; // the same width as in styles.css
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.fov = wide ? 26 : 30;
    // Words take the left on a wide screen, so the middle of the town moves right.
    if (wide) camera.setViewOffset(w, h, -w * 0.24, 0, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    draw();
  }
  const point = (event) => {
    if (event.pointerType !== 'mouse') return;
    pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
    pointer.y = (event.clientY / window.innerHeight) * 2 - 1;
  };
  let lost = false;
  const drop = () => { lost = true; go(); onLost?.(true); };
  // Three.js sets itself up again but draws nothing, which shows when the town stands still.
  const restore = () => { lost = false; draw(); go(); onLost?.(false); };
  renderer.domElement.addEventListener('webglcontextlost', drop);
  renderer.domElement.addEventListener('webglcontextrestored', restore);
  const watcher = new ResizeObserver(resize);
  watcher.observe(container);
  window.addEventListener('pointermove', point);
  document.addEventListener('visibilitychange', go);
  resize();
  go();

  return {
    setPaused(next) { paused = next; go(); },
    dispose() {
      gone = true;
      cancelAnimationFrame(frame);
      watcher.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', drop);
      renderer.domElement.removeEventListener('webglcontextrestored', restore);
      window.removeEventListener('pointermove', point);
      document.removeEventListener('visibilitychange', go);
      scene.traverse((item) => {
        item.geometry?.dispose();
        item.material?.dispose();
        if (item.isInstancedMesh) item.dispose();
      });
      sun.shadow.map?.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
