# Cover art: backed by Not Yet Ventures

The cover in public/blog-art/backed-by-not-yet-ventures.png is dot art made with the dot-art skill (Bloom).

1. `python3 scripts/blog-art/backed-by-not-yet-ventures/lockup.py 470 /tmp/art/lockup.svg` draws the Coere mark, a cross and the Not Yet Ventures mark on black, 1600 by 900.
2. Turn the SVG into /tmp/art/lockup.png with any browser screenshot at 1600 by 900.
3. `node <dot-art skill>/scripts/sheet.mjs scripts/blog-art/backed-by-not-yet-ventures/scene.ts --id backed --n 1 --size 1600x900 --dpr 1 --at 7.6 --assets /tmp/art --out cover.png`
4. Reduce it to 128 colours with no dithering before it goes in public.

The Not Yet Ventures mark is their own logo file, from notyet.vc.
