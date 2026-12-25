// Avatar 3D do Machina (three.js puro, sem depender da versao do React).
//
// Uso:
//   const avatar = createMachinaAvatar(elemento);   // elemento precisa ter tamanho (largura/altura)
//   avatar.setActive(true);                         // brilho ciano "pensando/falando"
//   avatar.dispose();                               // ao desmontar
//
// O modelo (public/machina.glb) e centralizado e escalado automaticamente,
// entao voce pode trocar o arquivo por outro GLB sem mexer neste codigo.

import {
  AmbientLight,
  Box3,
  DirectionalLight,
  Group,
  MathUtils,
  Mesh,
  Object3D,
  PerspectiveCamera,
  PointLight,
  Scene,
  SRGBColorSpace,
  Texture,
  Vector3,
  WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export interface MachinaAvatarOptions {
  /** URL do GLB. Padrao: /machina.glb (pasta public do frontend). */
  modelUrl?: string;
  /** O rosto acompanha o ponteiro do mouse. Padrao: true. */
  followMouse?: boolean;
  /** Comeca com o brilho de "pensando/falando" ligado. */
  active?: boolean;
  /** Comeca com o brilho de "ouvindo" ligado. */
  listening?: boolean;
  /** Volume da fala (0..1) neste instante; null = calado. O brilho segue este ritmo. */
  getSpeechLevel?: () => number | null;
  /** Força do brilho da fala. Padrao: 1. */
  speechGlow?: number;
  onReady?: () => void;
  onError?: (error: unknown) => void;
}

export interface MachinaAvatarHandle {
  /** Liga/desliga o brilho ciano pulsante (use enquanto o Machina responde). */
  setActive(active: boolean): void;
  /** Liga/desliga o brilho azul de "ouvindo" (efeito visual quando ativo via hotkey). */
  setListening(listening: boolean): void;
  /** Libera WebGL, listeners e memoria. */
  dispose(): void;
}

const MAX_YAW = 0.5; // giro lateral maximo (rad, ~29 graus)
const MAX_PITCH = 0.22; // inclinacao vertical maxima (rad)
const IDLE_AFTER_MS = 2500; // sem mexer o mouse por isso -> volta a olhar de frente

function disposeObject(root: Object3D) {
  root.traverse((obj) => {
    const mesh = obj as Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry?.dispose();
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      if (!material) continue;
      for (const value of Object.values(material)) {
        if (value instanceof Texture) value.dispose();
      }
      material.dispose();
    }
  });
}

export function createMachinaAvatar(
  container: HTMLElement,
  options: MachinaAvatarOptions = {},
): MachinaAvatarHandle {
  const { followMouse = true, onReady, onError } = options;
  const baseUrl = ((import.meta as any).env?.BASE_URL as string | undefined) ?? '/';
  const modelUrl = options.modelUrl ?? `${baseUrl}machina.glb`;
  let active = options.active ?? false;
  let listening = options.listening ?? false;

  const reduceMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  } catch (error) {
    onError?.(error);
    return { setActive() {}, setListening() {}, dispose() {} };
  }
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const canvas = renderer.domElement;
  Object.assign(canvas.style, {
    width: '100%',
    height: '100%',
    display: 'block',
    opacity: '0',
    transition: 'opacity 600ms ease',
  });
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  container.appendChild(canvas);

  // ---- cena e luzes -------------------------------------------------------
  const scene = new Scene();
  const camera = new PerspectiveCamera(28, 1, 0.05, 50);

  scene.add(new AmbientLight(0xffffff, 1.2));
  const key = new DirectionalLight(0xffffff, 2.2);
  key.position.set(2, 3, 4);
  scene.add(key);
  // contorno ciano neon atras/esquerda
  const rim = new PointLight(0x51c5fd, 5, 0, 2);
  rim.position.set(-1.6, 0.6, -1.2);
  scene.add(rim);
  // brilho na frente do rosto, so aparece quando "ativo"
  const glow = new PointLight(0x51c5fd, 0, 0, 2);
  glow.position.set(0, 0.1, 1.2);
  scene.add(glow);
  // brilho roxo na frente do rosto, so aparece quando "ouvindo" (hotkey)
  const listenGlow = new PointLight(0x8e6dfc, 0, 0, 2);
  listenGlow.position.set(0, 0.1, 1.2);
  scene.add(listenGlow);
  // acento rosa do outro lado, completa a paleta neon
  const accent = new PointLight(0xfe2c80, 3.5, 0, 2);
  accent.position.set(1.6, -0.4, -1.0);
  scene.add(accent);

  const pivot = new Group(); // gira em torno do centro do modelo
  scene.add(pivot);

  // ---- camera: enquadra o modelo no tamanho do container -------------------
  let modelSize = new Vector3(1, 1, 1);

  function fitCamera() {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    const aspect = w / h;
    camera.aspect = aspect;
    const tanHalf = Math.tan(MathUtils.degToRad(camera.fov) / 2);
    // raio horizontal considerando o giro (cabeca + chifres nao cortam ao virar)
    const halfW = Math.hypot(modelSize.x / 2, modelSize.z / 2);
    const fitH = modelSize.y / 2 / tanHalf;
    const fitW = halfW / (tanHalf * aspect);
    const distance = Math.max(fitH, fitW) * 1.08 + modelSize.z / 2;
    camera.position.set(0, 0, distance);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
  }

  function resize() {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false);
    fitCamera();
  }
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  resize();

  // ---- carrega o modelo ---------------------------------------------------
  let disposed = false;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.load(
    modelUrl,
    (gltf) => {
      if (disposed) {
        disposeObject(gltf.scene);
        return;
      }
      const model = gltf.scene;
      // altura 1, centrado na origem
      const size0 = new Box3().setFromObject(model).getSize(new Vector3());
      model.scale.multiplyScalar(1 / (size0.y || 1));
      const box = new Box3().setFromObject(model);
      model.position.sub(box.getCenter(new Vector3()));
      modelSize = box.getSize(new Vector3());
      pivot.add(model);
      fitCamera();
      canvas.style.opacity = '1';
      onReady?.();
    },
    undefined,
    (error) => {
      console.error('[Machina avatar] falha ao carregar', modelUrl, error);
      if (!disposed) onError?.(error);
    },
  );

  // ---- mouse --------------------------------------------------------------
  const pointer = { x: 0, y: 0 };
  let lastMove = -Infinity;

  const onPointerMove = (e: PointerEvent) => {
    const rect = container.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    pointer.x = MathUtils.clamp((e.clientX - cx) / (window.innerWidth * 0.5), -1, 1);
    pointer.y = MathUtils.clamp(-(e.clientY - cy) / (window.innerHeight * 0.5), -1, 1);
    lastMove = performance.now();
  };
  const onMouseLeave = () => {
    lastMove = -Infinity;
  };
  if (followMouse && !reduceMotion) {
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.documentElement.addEventListener('mouseleave', onMouseLeave);
  }

  // ---- animacao -----------------------------------------------------------
  let raf = 0;
  let last = 0;
  let t = 0;
  let yaw = 0;
  let pitch = 0;
  let glowLevel = 0;
  let speech = 0;

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    t += dt;

    const motion = reduceMotion ? 0 : 1;
    const looking = followMouse && !reduceMotion && now - lastMove < IDLE_AFTER_MS;
    const targetYaw = (looking ? pointer.x * MAX_YAW : 0) + Math.sin(t * 0.5) * 0.07 * motion;
    const targetPitch = (looking ? -pointer.y * MAX_PITCH : 0) + Math.sin(t * 0.7) * 0.015 * motion;

    const k = 1 - Math.exp(-dt * 5);
    yaw += (targetYaw - yaw) * k;
    pitch += (targetPitch - pitch) * k;
    pivot.rotation.set(pitch, yaw, 0);
    pivot.position.y = Math.sin(t * 1.1) * 0.012 * motion;

    // sobe na hora com a sílaba e apaga um pouco mais devagar
    const level = options.getSpeechLevel?.() ?? null;
    const loud = (level ?? 0) * (options.speechGlow ?? 1);
    speech += (loud - speech) * (1 - Math.exp(-dt * (loud > speech ? 40 : 14)));
    const glowTarget = active && level === null ? 2.4 + Math.sin(t * 5) * 0.9 * motion : 0;
    glowLevel += (glowTarget - glowLevel) * (1 - Math.exp(-dt * 6));
    glow.intensity = glowLevel + speech * 9;
    rim.intensity = 5 + speech * 22;
    canvas.style.filter =
      speech > 0.02
        ? `drop-shadow(0 0 ${(4 + speech * 20).toFixed(1)}px rgba(81,197,253,${(0.35 + speech * 0.65).toFixed(2)}))`
        : '';

    const listenGlowTarget = listening ? 1.8 + Math.sin(t * 3) * 0.6 * motion : 0;
    listenGlow.intensity += (listenGlowTarget - listenGlow.intensity) * (1 - Math.exp(-dt * 6));

    if (pivot.children.length > 0) renderer.render(scene, camera);
  }

  function start() {
    if (raf || disposed) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  // pausa quando a aba esta oculta ou o avatar saiu da tela
  let onScreen = true;
  const sync = () => (onScreen && !document.hidden ? start() : stop());
  const intersection = new IntersectionObserver((entries) => {
    onScreen = entries[entries.length - 1]?.isIntersecting ?? true;
    sync();
  });
  intersection.observe(container);
  document.addEventListener('visibilitychange', sync);
  sync();

  return {
    setActive(value: boolean) {
      active = value;
    },
    setListening(value: boolean) {
      listening = value;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      stop();
      window.removeEventListener('pointermove', onPointerMove);
      document.documentElement.removeEventListener('mouseleave', onMouseLeave);
      document.removeEventListener('visibilitychange', sync);
      resizeObserver.disconnect();
      intersection.disconnect();
      disposeObject(pivot);
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
