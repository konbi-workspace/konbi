"""konbi player (draw/winamp.html) on its own, framed as Drive frames it (an opaque origin):
two generated songs are sent in, it plays on a click and not before. Needs only the draw
container: E2E_DRAW=http://draw (default), on the stack's network. The CORS header Caddy
adds on draw.<domain> (a sandboxed frame needs it for module scripts) is added here."""
import os, sys
from playwright.sync_api import sync_playwright

DRAW = os.environ.get("E2E_DRAW", "http://draw")
HOST = """<!doctype html><style>body{margin:0;background:#111827}iframe{border:0;width:100vw;height:100vh}</style>
<iframe sandbox="allow-scripts" src="%s/winamp.html"></iframe><script>
function wav(f){const r=8000,n=r*20,v=new DataView(new ArrayBuffer(44+n*2)),s=(o,t)=>[...t].forEach((c,i)=>v.setUint8(o+i,c.charCodeAt(0)));
s(0,'RIFF');v.setUint32(4,36+n*2,true);s(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,r,true);
v.setUint32(28,r*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);s(36,'data');v.setUint32(40,n*2,true);
for(let i=0;i<n;i++)v.setInt16(44+i*2,Math.sin(2*Math.PI*f*i/r)*12000,true);return v.buffer}
window.said=[];const frame=document.querySelector('iframe');
addEventListener('message',e=>{if(e.source!==frame.contentWindow||e.data.konbiwinamp!==1)return;said.push(e.data.type);
if(e.data.type==='ready'){const p=(type,name,f)=>frame.contentWindow.postMessage({konbiwinamp:1,type,track:{name,mime:'audio/wav',bytes:wav(f)}},'*');p('load','first tone.wav',440);p('add','second tone.wav',660)}});
</script>"""

def as_caddy(route):
    got = route.fetch()
    route.fulfill(response=got, headers={**got.headers, "access-control-allow-origin": "*"})

ok = {}
def step(name, value): ok[name] = bool(value); print("ok  " if value else "FAIL", name)

with sync_playwright() as p:
    b = p.chromium.launch()
    for label, size in (("desk", {"width": 760, "height": 560}), ("phone", {"width": 390, "height": 700})):
        page = b.new_page(viewport=size); errors = []
        page.on("pageerror", lambda e: errors.append(str(e)[:200]))
        page.route("http://host.test/", lambda r: r.fulfill(content_type="text/html", body=HOST % DRAW))
        page.route(DRAW + "/**", as_caddy)
        page.goto("http://host.test/"); page.wait_for_timeout(5000)
        f = page.frames[1]
        step(f"{label}: shown", "shown" in page.evaluate("said") and f.locator("#main-window").count() == 1)
        titles = f.locator("#playlist-window").inner_text() if f.locator("#playlist-window").count() else ""
        step(f"{label}: both songs listed", "first tone" in titles and "second tone" in titles)
        still = f.locator("#time").inner_html()
        page.wait_for_timeout(1500)
        step(f"{label}: nothing plays by itself", f.locator("#time").inner_html() == still)
        f.locator("#play").click(); page.wait_for_timeout(3000)
        step(f"{label}: plays on a click", f.locator("#time").inner_html() != still)
        if os.path.isdir("/out"): page.screenshot(path=f"/out/winamp-{label}.png")
        f.locator("#main-window #close").click(); page.wait_for_timeout(800)
        step(f"{label}: says it was closed", "closed" in page.evaluate("said"))
        step(f"{label}: no page errors", not errors); print(errors[:3] if errors else "", end="")
        page.close()
    b.close()
sys.exit(0 if all(ok.values()) else 1)
