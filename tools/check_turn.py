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
    // the neck: both edges, from the jaw to the collar
    { const n = P.neck, w = F.w*.165, y0 = F.y+F.h*.92, y1 = F.chin+F.h*.05, L = [], R = [], p = (x, y) => { m._column(x, y, H); return [H[0], H[1]]; };
      for (let i = 0; i <= 8; i++) { const y = y0+(y1-y0)*i/8; L.push(p(F.cx-w, y)); R.push(p(F.cx+w, y)); }
      const bend = E => { const a = E[0], b = E[8], l = D(a, b); return Math.max(...E.map(q => Math.abs((b[0]-a[0])*(q[1]-a[1])-(b[1]-a[1])*(q[0]-a[0]))/l))/(2*w); }, ang = E => Math.atan2(E[0][0]-E[8][0], E[8][1]-E[0][1])*180/Math.PI;
      const W = L.map((q, i) => D(q, R[i])/(2*w)); r.neck = [Math.max(bend(L), bend(R)), Math.min(...W), Math.max(...W), Math.abs(ang(L)-ang(R)), Math.abs(ang(L))];
      // the jaw has to cover the top of the neck on both sides
      const q = p(F.cx, n.y), j = [head(F.x+F.w*.12, F.y+F.h*.72), head(F.x+F.w*.88, F.y+F.h*.72)]; r.cover = Math.min(p(F.cx-w, n.y)[0]-j[0][0], j[1][0]-p(F.cx+w, n.y)[0])/F.w; }
    out.push(r);
  }
  __vugoke.force = null; return out;
}"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader'])
        pg = await (await b.new_context(service_workers='block')).new_page()
        await pg.goto(sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8770/index.html?model=koyuki'); await pg.wait_for_timeout(4500)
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
    rule('首の線の曲がり', lambda r: r['neck'][0], 0, 0.01); rule('首の太さ(細い所)', lambda r: r['neck'][1], 0.97, 1.03); rule('首の太さ(太い所)', lambda r: r['neck'][2], 0.97, 1.03)
    rule('首の左右の線の角度の差(度)', lambda r: r['neck'][3], 0, 1); rule('首の傾き(度)', lambda r: r['neck'][4], 0, 13); rule('首の上があごに隠れる余裕', lambda r: r['cover'], 0.02, 9)
    print('合格' if not bad else f'不合格({bad}項目)'); sys.exit(bool(bad))
asyncio.run(main())
