// VRM 0.x / 1.0 avatars via three.js (MIT) + @pixiv/three-vrm (MIT).
export class VrmEngine {
  constructor() {
    this.kind = 'vrm';
    this.canvas = document.createElement('canvas');
    this.width = 1200; this.height = 1500;
    this.canvas.width = this.width; this.canvas.height = this.height;
    this.p = null; this.t = 0;
  }

  async load(file) {
    const THREE = await import('three');
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const { VRMLoaderPlugin, VRMUtils } = await import('@pixiv/three-vrm');
    this.THREE = THREE;
    const r = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    r.setSize(this.width, this.height, false);
    r.setClearColor(0x000000, 0);
    r.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer = r;
    const scene = new THREE.Scene();
    scene.add(new THREE.AmbientLight(0xffffff, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(0.6, 1.2, 1.5); scene.add(sun);
    this.scene = scene;

    const loader = new GLTFLoader();
    loader.register(parser => new VRMLoaderPlugin(parser));
    const url = URL.createObjectURL(file);
    const gltf = await loader.loadAsync(url);
    URL.revokeObjectURL(url);
    const vrm = gltf.userData.vrm;
    if (!vrm) throw new Error('VRMとして読めませんでした');
    VRMUtils.removeUnnecessaryVertices(gltf.scene);
    VRMUtils.rotateVRM0(vrm);
    scene.add(vrm.scene);
    this.vrm = vrm;
    this.name = (vrm.meta && (vrm.meta.name || vrm.meta.title)) || file.name.replace(/\.vrm$/i, '');

    // arms down from the T-pose
    const b = n => vrm.humanoid.getNormalizedBoneNode(n);
    this.bone = { head: b('head'), neck: b('neck'), spine: b('spine'), chest: b('chest') || b('upperChest') };
    const la = b('leftUpperArm'), ra = b('rightUpperArm');
    if (la) la.rotation.z = -1.2;
    if (ra) ra.rotation.z = 1.2;
    const lf = b('leftLowerArm'), rf = b('rightLowerArm');
    if (lf) lf.rotation.z = -0.15;
    if (rf) rf.rotation.z = 0.15;
    vrm.update(0);

    // frame the upper body
    const head = new THREE.Vector3();
    (this.bone.head || vrm.scene).getWorldPosition(head);
    const cam = new THREE.PerspectiveCamera(24, this.width / this.height, 0.05, 20);
    cam.position.set(0, head.y - 0.12, 1.55);
    cam.lookAt(0, head.y - 0.2, 0);
    this.camera = cam;
  }

  expressions() {
    const em = this.vrm && this.vrm.expressionManager;
    if (!em) return [];
    const std = new Set(['aa', 'ih', 'ou', 'ee', 'oh', 'blink', 'blinkLeft', 'blinkRight', 'happy', 'angry', 'sad', 'relaxed', 'surprised', 'neutral', 'lookUp', 'lookDown', 'lookLeft', 'lookRight']);
    return em.expressions.map(e => e.expressionName).filter(n => !std.has(n));
  }
  setModelExpression(name) { this.custom = this.custom === name ? null : name; }

  update(p, dt) {
    this.p = p; this.t += dt;
    const v = this.vrm; if (!v) return;
    const B = this.bone;
    const yaw = p.yaw * 0.6, pit = p.pitch * 0.45, roll = -p.roll * Math.PI / 180;
    if (B.neck) B.neck.rotation.set(pit * 0.4, yaw * 0.4, roll * 0.4);
    if (B.head) B.head.rotation.set(pit * 0.6, yaw * 0.6, roll * 0.6);
    if (B.chest) B.chest.rotation.set(p.breath * 0.015, yaw * 0.15, roll * 0.1);
    if (B.spine) B.spine.rotation.y = yaw * 0.1;
    const em = v.expressionManager;
    if (em) {
      const set = (n, x) => { if (em.getExpression(n)) em.setValue(n, x); };
      const happy = p.expr === 'happy';
      set('blinkLeft', happy ? 0 : p.eyeR);        // VRM "left" = the avatar's left = screen right
      set('blinkRight', happy ? 0 : p.eyeL);
      const o = p.shape === 'o';
      set('aa', o ? 0 : p.mouth); set('oh', o ? p.mouth : 0);
      set('happy', happy ? 1 : p.smile * 0.4);
      set('angry', p.expr === 'annoyed' ? 1 : 0);
      set('surprised', p.expr === 'surprised' ? 1 : 0);
      set('relaxed', p.expr === 'sleepy' || p.expr === 'smug' ? 0.8 : 0);
      for (const n of this.expressions()) em.setValue(n, this.custom === n ? 1 : 0);
    }
    v.update(dt);
  }

  render() { if (this.renderer) this.renderer.render(this.scene, this.camera); }
  dispose() { try { this.renderer && this.renderer.dispose(); } catch (e) { /* ignore */ } }
}
