from pathlib import Path
import re, sys

TARGETS = ['index.html', 'AZOBSS-Market/index.html', 'AZOBSSTV/index.html', 'Bookmarks/index.html', 'CAD-Tools-&-Resources/index.html', 'Makan-Malaysia/index.html', 'PC-Build/index.html', 'PC-Build/Build-Sendiri/index.html', 'PC-IT-Services/index.html', 'Perkhidmatan-Ukur-Tanah/index.html', 'Promosi-Bisnes/index.html', 'Sewaan/index.html', 'Software-Tools/index.html', 'Sound-Effects/index.html', 'Tempah-Servis-IT/index.html', 'Tempah-Website/index.html', 'Tempahan-Makanan/index.html', 'Troubleshoot-PC-Online/index.html', 'Upgrade-Parts/index.html', 'Web-Pilihan/index.html', 'affiliate-shop/index.html', 'cart/index.html', 'checkout/index.html', 'liyabudun/index.html', 'lucky-draw/index.html', 'solattime/index.html', 'tech/index.html', 'tools/index.html', 'PA-BM/index.html']
FRAGMENT = '<div id="azobss-business-policy-footer" style="box-sizing:border-box;width:100%;max-width:1200px;margin:0 auto;padding:20px 16px;text-align:center;line-height:1.65;font:normal 13px/1.65 system-ui,sans-serif;color:#b8c9db;">\n<div style="font-weight:700;color:#e6effa;">AZOBSS ENTERPRISE &nbsp;·&nbsp; SSM: 202603287983 (CT0171167-W)</div>\n<div>30-1B, Jalan Pinggiran 2/2, Pinggiran Batu Caves, 68100 Batu Caves, Selangor, Malaysia</div>\n<div><a style="color:#9bd5ff;" href="mailto:zedan9107@gmail.com">zedan9107@gmail.com</a> &nbsp;·&nbsp; <a style="color:#9bd5ff;" href="tel:+601135600723">011-356 00723</a></div>\n<div role="navigation" aria-label="Business policies" style="display:flex;justify-content:center;flex-wrap:wrap;gap:8px 18px;margin-top:12px;"><a href="/Refund-Policy/" style="color:#9bd5ff;text-decoration:underline;">Refund Policy / Polisi Bayaran Balik</a><a href="/Privacy-Policy/" style="color:#9bd5ff;text-decoration:underline;">Privacy Policy / Polisi Privasi</a><a href="/Terms-and-Conditions/" style="color:#9bd5ff;text-decoration:underline;">Terms &amp; Conditions / Terma &amp; Syarat</a><a href="/Delivery-and-Lead-Time/" style="color:#9bd5ff;text-decoration:underline;">Delivery &amp; Lead Time / Penghantaran</a></div></div>'
MARKER = 'id="azobss-business-policy-footer"'

def patch(source):
    if MARKER in source:
        return source
    closes = list(re.finditer(r'</footer\s*>', source, re.I))
    if closes:
        pos = closes[-1].start()
        return source[:pos] + '\n' + FRAGMENT + '\n' + source[pos:]
    bodies = list(re.finditer(r'</body\s*>', source, re.I))
    if not bodies:
        raise ValueError("No closing body tag")
    pos = bodies[-1].start()
    return source[:pos] + '\n<footer style="background:#101a28;border-top:1px solid #294055;">' + FRAGMENT + '</footer>\n' + source[pos:]

def main():
    root = Path(sys.argv[1]).resolve() if len(sys.argv)>1 else Path(__file__).resolve().parent
    if not (root/'index.html').is_file() or not (root/'Software-Tools/index.html').is_file():
        sys.exit("ERROR: Run this script in the AZOBSS website root (index.html and Software-Tools required).")
    required = ['Refund-Policy','Privacy-Policy','Terms-and-Conditions','Delivery-and-Lead-Time']
    if not all((root/p/'index.html').is_file() for p in required):
        sys.exit("ERROR: Copy the four policy folders into the website root first.")
    changes=[]; failures=[]
    for rel in TARGETS:
        p=root/rel
        if not p.is_file():
            print("SKIP missing:",rel); continue
        try:
            raw=p.read_bytes()
            src=raw.decode('utf-8')
            updated=patch(src)
            if src!=updated:
                changes.append((p,updated.encode('utf-8')))
            else: print("ALREADY:",rel)
        except (UnicodeError,ValueError) as exc:
            failures.append(rel); print("ERROR:",rel,exc)
    if failures:
        sys.exit("Aborted: no files changed. Review errors first.")
    for p,data in changes:
        p.write_bytes(data)
        print("UPDATED:",p.relative_to(root))
    print("Done:",len(changes),"pages updated. Existing scripts, prices and payment flows unchanged by this script.")

if __name__ == '__main__':
    main()
