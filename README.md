# Fractal Infinity 4K Pro

A cinematic real-time Mandelbrot and Julia explorer built for desktop and mobile browsers.

## Highlights

- 4K-class live rendering mode
- Dedicated 3840 × 2160 PNG export
- Compensated double-single shader precision for deeper Mandelbrot zooming
- Continuous deep-zoom journey with precision portals
- Professional cinematic interface and cinema mode
- Six metallic colour grades
- Mouse, touch, pinch, fullscreen and keyboard controls
- No frameworks, accounts or internet connection required

## Start on Linux

```bash
chmod +x run.sh
./run.sh
```

Then open:

```text
http://localhost:8082
```

You can choose another port:

```bash
./run.sh 9000
```

## Controls

- Mouse wheel: zoom toward the pointer
- Drag: move around
- Double-click: dive inward
- Two-finger pinch: touch zoom
- Space: start or pause the deep-zoom journey
- R: reset
- C: cinema mode
- + / -: centre zoom

## 4K note

The default **True 4K Ultra** mode renders a 4K-class internal frame buffer matched to the browser window's aspect ratio. On a 16:9 display this is 3840 × 2160. The **Export 4K PNG** button always creates a dedicated 3840 × 2160 fractal image when the GPU supports that viewport size.

A mathematical fractal has unlimited theoretical detail, but physical computers have finite numerical precision. This explorer uses enhanced precision and then transitions through genuine Mandelbrot landmarks to keep the journey continuing cleanly instead of collapsing into large square pixels.

## Licence

Original code and documentation are [source-available under the fractal-infinity-4k-pro Non-Commercial Licence 1.0](LICENSE). Free personal and educational use, modification and sharing are permitted for non-commercial purposes with attribution. Commercial use, including resale and internal business use, requires prior written permission. Third-party terms and earlier grants remain in force. [Previous licence](https://github.com/Black7i77/fractal-infinity-4k-pro/blob/11ca655411b577d72451fac9af8986792820c9c3/LICENSE). See [licensing details](LICENSING.md).
