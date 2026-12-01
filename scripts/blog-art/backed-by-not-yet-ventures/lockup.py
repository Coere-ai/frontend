import base64,re,sys
blade="M 42 460 L 88 190 L 220 58 L 332 170 L 168 334 Z"
turned=re.sub(r'(\d+) (\d+)', lambda m: f"{512-int(m.group(1))} {512-int(m.group(2))}", blade)
nyv=base64.b64encode(open('public/partners/not-yet-ventures.png','rb').read()).decode()
W,H=1600,900; S=int(sys.argv[1]) if len(sys.argv)>1 else 470
cx1, cx2 = 400, 1200
svg=f'''<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">
<defs><linearGradient id="c" gradientUnits="userSpaceOnUse" x1="0" y1="40" x2="0" y2="472"><stop offset="0" stop-color="#a3b0fd"/><stop offset="0.5" stop-color="#7584f8"/><stop offset="1" stop-color="#4a5cf0"/></linearGradient></defs>
<rect width="{W}" height="{H}" fill="#000"/>
<g transform="translate({cx1-S/2} {H/2-S/2}) scale({S/512})" fill="url(#c)"><path d="{blade}"/><path d="{turned}"/></g>
<g stroke="#ffffff" stroke-width="16" stroke-linecap="round"><line x1="{800-40}" y1="{H/2-40}" x2="{800+40}" y2="{H/2+40}"/><line x1="{800+40}" y1="{H/2-40}" x2="{800-40}" y2="{H/2+40}"/></g>
<image href="data:image/png;base64,{nyv}" x="{cx2-S*0.6}" y="{H/2-S*0.6}" width="{S*1.2}" height="{S*1.2}"/>
</svg>'''
open(sys.argv[2] if len(sys.argv)>2 else 'lockup.svg','w').write(svg)
