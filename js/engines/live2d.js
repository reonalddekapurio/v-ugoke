// Live2D Cubism 3/4/5 models via pixi-live2d-display (MIT) + pixi.js v6 (MIT).
// The Cubism Core runtime belongs to Live2D Inc. and is NOT bundled: the user adds
// live2dcubismcore.min.js once (vendor/live2d/ or the "Cubism Core を入れる" button).
import { loadScript, idbGet } from '../util.js';

const V = p => new URL('../../vendor/' + p, import.meta.url).href;

export async function ensureCubism() {
  if (!window.Live2DCubismCore) {
    try { await loadScript(V('live2d/live2dcubismcore.min.js')); } catch (e) { /* not placed */ }
  }
  if (!window.Live2DCubismCore) {
    const blob = await idbGet('cubismCore');
    if (blob) { try { await loadScript(URL.createObjectURL(blob)); } catch (e) { /* blocked */ } }
  }
  if (!window.Live2DCubismCore) throw Object.assign(new Error('Cubism Core がありません'), { code: 'nocore' });
  await loadScript(V('pixi.min.js'));
  await loadScript(V('pixi-live2d-display-cubism4.min.js'));
  return window.PIXI.live2d.Live2DModel;
}

export class Live2DEngine {
  constructor() {
    this.kind = 'live2d';
    this.canvas = document.createElement('canvas');
    this.width = 1200; this.height = 1600;
    this.canvas.width = this.width; this.canvas.height = this.height;
    this.p = null;
  }

  async load(files) {
    const Live2DModel = await ensureCubism();
    this.app = new window.PIXI.Application({
      view: this.canvas, width: this.width, height: this.height,
      backgroundAlpha: 0, antialias: true, preserveDrawingBuffer: true, autoStart: false,
    });
    const model = await Live2DModel.from(files, { autoInteract: false, autoUpdate: false });
    this.model = model;
    const sc = Math.min(this.width / model.width, this.height / model.height) * 0.98;
    model.scale.set(sc);
    model.anchor.set(0.5, 0.5);
    model.position.set(this.width / 2, this.height / 2);
    this.app.stage.addChild(model);
    const im = model.internalModel;
    im.eyeBlink = undefined;                       // the app drives the eyes
    const settingsName = (files.find(f => /model3?\.json$/.test(f.name)) || {}).name || 'Live2D';
    this.name = settingsName.replace(/\.model3?\.json$/, '');
    im.on('beforeModelUpdate', () => this._apply());
  }

  expressions() {
    const em = this.model && this.model.internalModel.motionManager.expressionManager;
    if (!em || !em.definitions) return [];
    return em.definitions.map(d => d.Name || d.name).filter(Boolean);
  }
  setModelExpression(name) { if (this.model) this.model.expression(name); }

  _apply() {
    const p = this.p; if (!p) return;
    const c = this.model.internalModel.coreModel;
    const set = (id, v) => { try { c.setParameterValueById(id, v); } catch (e) { /* missing param */ } };
    set('ParamAngleX', p.yaw * 30);
    set('ParamAngleY', -p.pitch * 30);
    set('ParamAngleZ', -p.roll);
    set('ParamBodyAngleX', p.yaw * 10);
    set('ParamBodyAngleZ', -p.roll * 0.3);
    set('ParamEyeBallX', p.eyeX || 0); set('ParamEyeBallY', -(p.eyeY || 0));
    set('ParamEyeLOpen', 1 - p.eyeR);              // Live2D "L" = the model's left = screen right
    set('ParamEyeROpen', 1 - p.eyeL);
    const w = p.ex || {}, smile = Math.max(w.happy || 0, w.joy || 0, 0.5 * (w.soft || 0));
    set('ParamEyeLSmile', Math.max(smile, w.wink || 0)); set('ParamEyeRSmile', smile);
    set('ParamMouthOpenY', p.mouth);
    set('ParamMouthForm', Math.max(-1, Math.min(1, p.smile * 2 + smile) - 2 * (w.annoyed || 0)));
    set('ParamBreath', (p.breath + 1) / 2);
    set('ParamCheek', p.blush);
  }

  update(p, dt) { this.p = p; if (this.model) this.model.update(dt * 1000); }
  render() { if (this.app) this.app.renderer.render(this.app.stage); }
  dispose() { try { this.app && this.app.destroy(false, { children: true }); } catch (e) { /* ignore */ } }
}
