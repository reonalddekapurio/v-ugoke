"""合格判定:顔を左右・上下に向けたとき、目・口・顔の線がゆがまないかを数字で調べる。
使い方: python3 -m http.server 8770 を動かしたまま  python3 tools/check_turn.py   (要 playwright + Chrome)
1つでも基準を外れたら NG で終わる。公開する前に必ず通す。"""
import asyncio, sys
from playwright.async_api import async_playwright
JS = """() => {
  const m = __vugoke.getModel(), P = m.rig.parts, F = m.F, H = [0,0,0,0,0,0], out = [];
  const head = (x, y) => { m._head(x, y, 1, H); return [H[0], H[1]]; };
  const keep = (x, y, e) => { const w = P[e].layers.white; m._keep(x, y, 1, w.x + w.img.width/2, w.y + w.img.height/2, H); return [H[0], H[1]]; };
  const D = (a, b) => Math.hypot(a[0]-b[0], a[1]-b[1]);
  for (const g of [1, 1.4]) for (const yaw of [-1, -.6, -.3, .3, .6, 1]) for (const pitch of [-.7, 0, .7]) for (const roll of [-15, 0, 15]) {
    __vugoke.force = {}; for (let i = 0; i < 3; i++) __vugoke.step(1/60, {yaw: yaw*g, pitch, roll, eyeL: 0, eyeR: 0, breath: 0, mouth: 0});
    m._setState(m.last);
    const r = {yaw: yaw*g, pitch, roll};
    for (const e of ['eyeL', 'eyeR']) { const w = P[e].layers.white, x0 = w.x, x1 = w.x+w.img.width, y0 = w.y, y1 = w.y+w.img.height, cx = (x0+x1)/2, cy = (y0+y1)/2;
      const W = D(keep(x0,cy,e), keep(x1,cy,e))/(x1-x0), T = D(keep(cx,y0,e), keep(cx,y1,e))/(y1-y0); r[e] = [W, T]; }
    // middle line: how far the nose and the mouth leave the straight line from brow to chin, in face widths
    const a = head(F.cx, F.y+F.h*.4), b = head(F.cx, F.y+F.h*.98), L = D(a, b), off = v => { const p = head(F.cx, F.y+F.h*v); return Math.abs((b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]))/L/F.w; };
    r.mid = Math.max(off(.6), off(.72), off(.83));
    // the two halves of the face at the height of the cheeks
    const c = head(F.cx, F.y+F.h*.7), l = head(F.x+F.w*.04, F.y+F.h*.7), q = head(F.x+F.w*.96, F.y+F.h*.7); r.half = [D(c,l)/(F.w*.46), D(c,q)/(F.w*.46)];
    // the neck must not lean like a board: sideways travel of its top against its foot, in neck lengths, without the tilt of the head
    if (!roll) { const n = P.neck, x = n.x + n.img.width/2, y0 = F.y+F.h*.97, y1 = n.y + n.img.height*.42, q = [0,0]; m._neck(x, y0, q); const u = q[0]; m._neck(x, y1, q); r.neck = Math.abs(u - q[0])/(n.img.width*.5); } else r.neck = 0;
    out.push(r);
  }
  __vugoke.force = null; return out;
}"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader'])
        pg = await (await b.new_context(service_workers='block')).new_page()
        await pg.goto(sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8770/index.html'); await pg.wait_for_timeout(4500)
        await pg.evaluate('__vugoke.manual = true'); R = await pg.evaluate(JS); await b.close()
    bad = 0
    def rule(name, f, lo, hi):
        nonlocal bad
        v = [(f(r), r) for r in R]; a = min(v, key=lambda t: t[0]); z = max(v, key=lambda t: t[0]); ok = a[0] >= lo and z[0] <= hi; bad += not ok
        print(('OK ' if ok else 'NG ') + f'{name}: {a[0]:.3f} 〜 {z[0]:.3f}(基準 {lo} 〜 {hi})')
    rule('目の横幅の変化', lambda r: min(r['eyeL'][0], r['eyeR'][0]), 0.84, 1.06); rule('目の横幅の変化(広い側)', lambda r: max(r['eyeL'][0], r['eyeR'][0]), 0.9, 1.07)
    rule('左右の目の幅の比', lambda r: min(r['eyeL'][0], r['eyeR'][0]) / max(r['eyeL'][0], r['eyeR'][0]), 0.82, 1)
    rule('目の縦の変化', lambda r: min(r['eyeL'][1], r['eyeR'][1]), 0.93, 1.07); rule('鼻・口・あごの線の曲がり', lambda r: r['mid'], 0, 0.02)
    rule('顔の左右の幅の比', lambda r: min(r['half']) / max(r['half']), 0.68, 1)
    rule('首の横ずれ', lambda r: r['neck'], 0, 0.3)
    print('合格' if not bad else f'不合格({bad}項目)'); sys.exit(bool(bad))
asyncio.run(main())
