(() => {
  "use strict";

  const canvas = document.getElementById("fractal");
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: true,
    powerPreference: "high-performance"
  });

  const boot = document.getElementById("boot");

  if (!gl) {
    document.body.innerHTML = `
      <main style="min-height:100vh;padding:48px;background:#030409;color:#fff;font-family:system-ui">
        <h1>WebGL 2 is required</h1>
        <p>Please open the explorer in a current version of Chrome, Firefox, Edge or Safari.</p>
      </main>`;
    return;
  }

  class DoubleFloat {
    constructor(hi, lo = 0) {
      this.hi = hi;
      this.lo = lo;
    }

    static from(value) {
      return new DoubleFloat(value, 0);
    }

    add(value) {
      const b = value instanceof DoubleFloat ? value : DoubleFloat.from(value);
      const sum = this.hi + b.hi;
      const v = sum - this.hi;
      const error = (this.hi - (sum - v)) + (b.hi - v) + this.lo + b.lo;
      const hi = sum + error;
      return new DoubleFloat(hi, error - (hi - sum));
    }

    sub(value) {
      const b = value instanceof DoubleFloat ? value : DoubleFloat.from(value);
      return this.add(new DoubleFloat(-b.hi, -b.lo));
    }

    mulNumber(value) {
      const splitter = 134217729;
      const product = this.hi * value;
      const ca = splitter * this.hi;
      const aHi = ca - (ca - this.hi);
      const aLo = this.hi - aHi;
      const cb = splitter * value;
      const bHi = cb - (cb - value);
      const bLo = value - bHi;
      const productError = ((aHi * bHi - product) + aHi * bLo + aLo * bHi) + aLo * bLo;
      const error = productError + this.lo * value;
      const hi = product + error;
      return new DoubleFloat(hi, error - (hi - product));
    }

    toNumber() {
      return this.hi + this.lo;
    }

    toFloatPair() {
      const high = Math.fround(this.hi);
      const low = Math.fround((this.hi - high) + this.lo);
      return [high, low];
    }
  }

  const vertexSource = `#version 300 es
    in vec2 a_position;
    void main() {
      gl_Position = vec4(a_position, 0.0, 1.0);
    }
  `;

  const fragmentSource = `#version 300 es
    precision highp float;
    precision highp int;

    out vec4 outColor;

    uniform vec2 u_resolution;
    uniform vec2 u_centerX;
    uniform vec2 u_centerY;
    uniform vec2 u_scale;
    uniform int u_iterations;
    uniform int u_type;
    uniform int u_palette;
    uniform float u_light;
    uniform float u_flow;
    uniform float u_time;
    uniform vec2 u_julia;
    uniform int u_precisionMode;

    vec2 dsQuickTwoSum(float a, float b) {
      float s = a + b;
      return vec2(s, b - (s - a));
    }

    vec2 dsTwoSum(float a, float b) {
      float s = a + b;
      float bb = s - a;
      return vec2(s, (a - (s - bb)) + (b - bb));
    }

    vec2 dsSplit(float a) {
      float t = a * 4097.0;
      float hi = t - (t - a);
      return vec2(hi, a - hi);
    }

    vec2 dsTwoProduct(float a, float b) {
      float product = a * b;
      vec2 as = dsSplit(a);
      vec2 bs = dsSplit(b);
      float error = ((as.x * bs.x - product) + as.x * bs.y + as.y * bs.x) + as.y * bs.y;
      return vec2(product, error);
    }

    vec2 dsAdd(vec2 a, vec2 b) {
      vec2 sum = dsTwoSum(a.x, b.x);
      sum.y += a.y + b.y;
      return dsQuickTwoSum(sum.x, sum.y);
    }

    vec2 dsSub(vec2 a, vec2 b) {
      return dsAdd(a, vec2(-b.x, -b.y));
    }

    vec2 dsMul(vec2 a, vec2 b) {
      vec2 product = dsTwoProduct(a.x, b.x);
      product.y += a.x * b.y + a.y * b.x + a.y * b.y;
      return dsQuickTwoSum(product.x, product.y);
    }

    vec2 dsMulFloat(vec2 a, float b) {
      return dsMul(a, vec2(b, 0.0));
    }

    float dsValue(vec2 a) {
      return a.x + a.y;
    }

    vec2 complexSquare(vec2 z) {
      return vec2(z.x * z.x - z.y * z.y, 2.0 * z.x * z.y);
    }

    vec3 cosinePalette(float t, vec3 a, vec3 b, vec3 c, vec3 d) {
      return a + b * cos(6.28318530718 * (c * t + d));
    }

    vec3 paletteAt(float t) {
      if (u_palette == 1) {
        return cosinePalette(t, vec3(.50), vec3(.50), vec3(1.0, 1.18, 1.42), vec3(.48, .12, .72));
      }
      if (u_palette == 2) {
        return cosinePalette(t, vec3(.48, .43, .55), vec3(.50, .46, .45), vec3(.82, 1.08, 1.32), vec3(.66, .22, .44));
      }
      if (u_palette == 3) {
        return cosinePalette(t, vec3(.50, .38, .20), vec3(.50, .46, .30), vec3(.82, .70, .58), vec3(.02, .06, .12));
      }
      if (u_palette == 4) {
        return cosinePalette(t, vec3(.43, .53, .64), vec3(.39, .43, .47), vec3(.58, .80, 1.04), vec3(.46, .56, .72));
      }
      if (u_palette == 5) {
        float g = .08 + .92 * pow(.5 + .5 * cos(6.28318530718 * t), 1.35);
        return vec3(g * .74, g * .82, g);
      }
      return cosinePalette(t, vec3(.49, .50, .52), vec3(.51, .47, .49), vec3(1.0, .92, 1.08), vec3(.02, .18, .42));
    }

    void main() {
      float aspect = u_resolution.x / max(u_resolution.y, 1.0);
      vec2 uv = (gl_FragCoord.xy / u_resolution) * 2.0 - 1.0;

      float escaped = -1.0;
      float orbit = 0.0;
      float trap = 1000.0;
      float stripe = 0.0;

      if (u_precisionMode == 1 && u_type == 0) {
        vec2 cr = dsAdd(u_centerX, dsMulFloat(u_scale, uv.x * aspect));
        vec2 ci = dsAdd(u_centerY, dsMulFloat(u_scale, uv.y));
        vec2 zx = vec2(0.0);
        vec2 zy = vec2(0.0);

        for (int i = 0; i < 1400; i++) {
          if (i >= u_iterations) break;
          vec2 zx2 = dsMul(zx, zx);
          vec2 zy2 = dsMul(zy, zy);
          vec2 zxy = dsMul(zx, zy);
          zx = dsAdd(dsSub(zx2, zy2), cr);
          zy = dsAdd(dsMulFloat(zxy, 2.0), ci);

          float x = dsValue(zx);
          float y = dsValue(zy);
          float m2 = x * x + y * y;
          trap = min(trap, abs(y) + .22 * abs(x));
          orbit += exp(-2.8 * abs(m2 - 1.0)) * .014;
          stripe += .5 + .5 * sin(3.0 * atan(y, x));

          if (m2 > 1024.0) {
            escaped = float(i) + 1.0 - log2(max(log2(m2), .00001));
            stripe /= float(i + 1);
            break;
          }
        }
      } else {
        float scale = u_scale.x + u_scale.y;
        vec2 center = vec2(u_centerX.x + u_centerX.y, u_centerY.x + u_centerY.y);
        vec2 c = center + vec2(scale * uv.x * aspect, scale * uv.y);
        vec2 z = u_type == 1 ? c : vec2(0.0);
        if (u_type == 1) c = u_julia;

        for (int i = 0; i < 1400; i++) {
          if (i >= u_iterations) break;
          z = complexSquare(z) + c;
          float m2 = dot(z, z);
          trap = min(trap, abs(z.y) + .22 * abs(z.x));
          orbit += exp(-2.8 * abs(m2 - 1.0)) * .014;
          stripe += .5 + .5 * sin(3.0 * atan(z.y, z.x));

          if (m2 > 1024.0) {
            escaped = float(i) + 1.0 - log2(max(log2(m2), .00001));
            stripe /= float(i + 1);
            break;
          }
        }
      }

      if (escaped < 0.0) {
        float inner = clamp(orbit * .34 + exp(-10.0 * trap) * .08, 0.0, .13);
        vec3 core = vec3(.0022, .0031, .0068);
        outColor = vec4(core + inner * vec3(.08, .13, .20), 1.0);
        return;
      }

      float flowRate = mix(.010, .036, u_flow);
      float t = escaped * flowRate + u_time * .0055 * u_flow;
      vec3 color = paletteAt(t);

      float band = .67 + .33 * cos(escaped * .145);
      float metal = pow(clamp(1.0 - trap * .48, 0.0, 1.0), 3.2);
      float halo = clamp(orbit * 2.1, 0.0, 1.0);
      float satin = .80 + .20 * stripe;

      color *= (.62 + .50 * band) * satin;
      color += metal * (.12 + .58 * u_light);
      color += halo * .18 * u_light;
      color = pow(max(color, 0.0), vec3(.875));
      color *= smoothstep(0.0, 8.0, escaped);

      float vignette = 1.0 - .10 * dot(uv, uv);
      color *= vignette;

      float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5;
      color += dither / 255.0;

      outColor = vec4(color, 1.0);
    }
  `;

  function compileShader(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const message = gl.getShaderInfoLog(shader) || "Shader compilation failed.";
      gl.deleteShader(shader);
      throw new Error(message);
    }
    return shader;
  }

  function createProgram() {
    const vertex = compileShader(gl.VERTEX_SHADER, vertexSource);
    const fragment = compileShader(gl.FRAGMENT_SHADER, fragmentSource);
    const program = gl.createProgram();
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || "Shader linking failed.");
    }
    return program;
  }

  let program;
  try {
    program = createProgram();
  } catch (error) {
    console.error(error);
    document.body.innerHTML = `
      <main style="min-height:100vh;padding:48px;background:#030409;color:#fff;font-family:system-ui">
        <h1>Fractal engine error</h1>
        <pre style="white-space:pre-wrap">${String(error.message)}</pre>
      </main>`;
    return;
  }

  const uniforms = {
    resolution: gl.getUniformLocation(program, "u_resolution"),
    centerX: gl.getUniformLocation(program, "u_centerX"),
    centerY: gl.getUniformLocation(program, "u_centerY"),
    scale: gl.getUniformLocation(program, "u_scale"),
    iterations: gl.getUniformLocation(program, "u_iterations"),
    type: gl.getUniformLocation(program, "u_type"),
    palette: gl.getUniformLocation(program, "u_palette"),
    light: gl.getUniformLocation(program, "u_light"),
    flow: gl.getUniformLocation(program, "u_flow"),
    time: gl.getUniformLocation(program, "u_time"),
    julia: gl.getUniformLocation(program, "u_julia"),
    precisionMode: gl.getUniformLocation(program, "u_precisionMode")
  };

  const position = gl.getAttribLocation(program, "a_position");
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, -1,1, 1,-1, 1,1]), gl.STATIC_DRAW);
  gl.useProgram(program);
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const ui = Object.fromEntries([
    "brandHome", "resolutionBadge", "discoverBtn", "journeyBtn", "journeyLabel", "settingsBtn", "fullscreenBtn",
    "hero", "locationName", "heroTitle", "heroText", "drawer", "scrim", "closeDrawerBtn", "quality", "qualityTitle",
    "qualityDescription", "qualityChip", "fractalType", "palette", "palettePreview", "detail", "detailValue", "light",
    "lightValue", "flow", "flowValue", "juliaPanel", "juliaX", "juliaY", "juliaXValue", "juliaYValue", "resetBtn",
    "copyBtn", "exportBtn", "cinemaBtn", "renderResolution", "precisionLabel", "portalValue", "zoomValue", "coordinates",
    "depthValue", "outputValue", "depthFill", "journeyCard", "journeyDestination", "exportOverlay", "toast"
  ].map(id => [id, document.getElementById(id)]));

  const palettes = { chrome: 0, aurora: 1, violet: 2, solar: 3, ice: 4, obsidian: 5 };

  const qualityInfo = {
    auto: ["Adaptive Ultra", "Sharp while still responsive", "AUTO"],
    "4k": ["True 4K Ultra", "4K-class live frame buffer", "4K"],
    native: ["Native Display", "Matches your screen pixel density", "NATIVE"],
    performance: ["Performance", "Faster rendering for older GPUs", "FAST"]
  };

  const presets = [
    { name: "Seahorse Valley", x: -0.743643887037151, y: 0.13182590420533, scale: 0.036, title: "Enter the seahorse valley.", text: "One of the Mandelbrot set's most famous spiral coastlines." },
    { name: "Double Spiral", x: -0.7453, y: 0.1127, scale: 0.028, title: "Follow the double spiral.", text: "A layered boundary where repeating structures curl into one another." },
    { name: "Elephant Valley", x: 0.285, y: 0.01, scale: 0.052, title: "Cross elephant valley.", text: "Broad organic shapes split into increasingly intricate coastlines." },
    { name: "Lightning Fork", x: -1.25066, y: 0.02012, scale: 0.040, title: "Ride the lightning fork.", text: "A branching region filled with fine electrical filaments." },
    { name: "Mini Mandelbrot", x: -1.768778833, y: -0.001738996, scale: 0.010, title: "Find a universe within.", text: "A miniature Mandelbrot form surrounded by repeating satellites." },
    { name: "Spiral Gate", x: -0.761574, y: -0.0847596, scale: 0.020, title: "Pass through the spiral gate.", text: "A dramatic gateway into nested curls and metallic ribbons." },
    { name: "Needle Coast", x: -0.16, y: 1.0405, scale: 0.032, title: "Trace the needle coast.", text: "An elegant edge of spikes, filaments and repeating islands." }
  ];

  const maxViewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
  const MIN_PHYSICAL_SCALE = 2.5e-9;

  const state = {
    centerX: DoubleFloat.from(-0.5),
    centerY: DoubleFloat.from(0),
    scale: DoubleFloat.from(1.45),
    type: 0,
    palette: 0,
    iterations: 640,
    light: 0.72,
    flow: 0.48,
    juliaX: -0.745,
    juliaY: 0.113,
    quality: "4k",
    auto: false,
    presetIndex: 0,
    autoTarget: presets[0],
    sessionDepth: 0,
    portalCount: 0,
    pointers: new Map(),
    dragging: false,
    pinchDistance: 0,
    lastPointer: null,
    dirty: true,
    exporting: false,
    motionUntil: 0,
    previousTime: performance.now(),
    lastFlowFrame: 0,
    currentWidth: 0,
    currentHeight: 0
  };

  function showToast(message, duration = 1800) {
    ui.toast.textContent = message;
    ui.toast.classList.add("show");
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => ui.toast.classList.remove("show"), duration);
  }

  function openDrawer() {
    ui.drawer.classList.add("open");
    ui.scrim.classList.add("open");
  }

  function closeDrawer() {
    ui.drawer.classList.remove("open");
    ui.scrim.classList.remove("open");
  }

  function markMotion(milliseconds = 520) {
    state.motionUntil = performance.now() + milliseconds;
    state.dirty = true;
  }

  function physicalDepth() {
    return Math.max(0, Math.log10(1.45 / Math.max(Math.abs(state.scale.toNumber()), 1e-30)));
  }

  function even(value) {
    return Math.max(2, Math.round(value / 2) * 2);
  }

  function fitPixels(pixelCount, aspect) {
    let height = Math.sqrt(pixelCount / Math.max(aspect, .1));
    let width = height * aspect;
    const cap = Math.min(1, maxViewport[0] / width, maxViewport[1] / height);
    return [even(width * cap), even(height * cap)];
  }

  function desiredDimensions() {
    const aspect = Math.max(innerWidth / Math.max(innerHeight, 1), .2);
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

    if (state.quality === "4k") return fitPixels(3840 * 2160, aspect);
    if (state.quality === "performance") return fitPixels(Math.min(1600 * 900, innerWidth * innerHeight * 1.1), aspect);

    if (state.quality === "native") {
      const width = Math.min(maxViewport[0], even(innerWidth * dpr));
      const height = Math.min(maxViewport[1], even(innerHeight * dpr));
      return [width, height];
    }

    const nativePixels = innerWidth * innerHeight * dpr * dpr;
    const target = Math.min(2560 * 1440, Math.max(1920 * 1080, nativePixels));
    return fitPixels(target, aspect);
  }

  function updateResolutionUi() {
    const value = `${canvas.width} × ${canvas.height}`;
    ui.renderResolution.textContent = value;
    ui.resolutionBadge.textContent = state.quality === "4k" ? "4K ULTRA" : value;
    ui.outputValue.textContent = state.quality === "4k" ? "4K" : state.quality.toUpperCase();
  }

  function resize(force = false) {
    if (state.exporting) return;
    const [width, height] = desiredDimensions();
    if (force || canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      canvas.style.width = `${innerWidth}px`;
      canvas.style.height = `${innerHeight}px`;
      gl.viewport(0, 0, width, height);
      state.currentWidth = width;
      state.currentHeight = height;
      state.dirty = true;
      updateResolutionUi();
    }
  }

  function formatZoom(depth) {
    if (depth < 3) return `${(10 ** depth).toFixed(depth < 1 ? 2 : 0)}×`;
    if (depth < 15) {
      const exponent = Math.floor(depth);
      const mantissa = 10 ** (depth - exponent);
      return `${mantissa.toFixed(2)}e${exponent}×`;
    }
    return `10^${depth.toFixed(1)}×`;
  }

  function updateHud() {
    const depth = Math.max(0, state.sessionDepth);
    ui.zoomValue.textContent = formatZoom(depth);
    ui.depthValue.textContent = depth.toFixed(2);
    ui.coordinates.textContent = `${state.centerX.toNumber().toPrecision(11)} · ${state.centerY.toNumber().toPrecision(11)}`;
    ui.depthFill.style.width = `${((depth % 10) / 10) * 100}%`;
    ui.portalValue.textContent = String(state.portalCount);
    const deep = state.type === 0 && physicalDepth() >= 3.0;
    ui.precisionLabel.textContent = deep ? "DEEP DS" : "STANDARD";
  }

  function setHero(preset) {
    ui.locationName.textContent = preset.name.toUpperCase();
    const words = preset.title.split(" ");
    const breakAt = Math.max(1, Math.ceil(words.length / 2));
    ui.heroTitle.innerHTML = `${words.slice(0, breakAt).join(" ")}<br>${words.slice(breakAt).join(" ")}`;
    ui.heroText.textContent = preset.text;
  }

  function updateJourneyUi() {
    ui.journeyLabel.textContent = state.auto ? "Pause deep zoom" : "Start deep zoom";
    ui.journeyBtn.classList.toggle("running", state.auto);
    ui.journeyCard.classList.toggle("show", state.auto);
    ui.journeyDestination.textContent = state.autoTarget.name;
  }

  function setView(preset, announce = true, keepDepth = false) {
    state.centerX = DoubleFloat.from(preset.x);
    state.centerY = DoubleFloat.from(preset.y);
    state.scale = DoubleFloat.from(preset.scale);
    state.autoTarget = preset;
    if (!keepDepth) {
      state.sessionDepth = Math.max(0, Math.log10(1.45 / preset.scale));
      state.portalCount = 0;
    }
    setHero(preset);
    markMotion();
    updateHud();
    if (announce) showToast(preset.name);
  }

  function resetView() {
    state.auto = false;
    state.type = 0;
    ui.fractalType.value = "mandelbrot";
    ui.juliaPanel.hidden = true;
    state.centerX = DoubleFloat.from(-0.5);
    state.centerY = DoubleFloat.from(0);
    state.scale = DoubleFloat.from(1.45);
    state.sessionDepth = 0;
    state.portalCount = 0;
    ui.locationName.textContent = "THE MANDELBROT SET";
    ui.heroTitle.innerHTML = "Go beyond<br>the visible.";
    ui.heroText.textContent = "A genuine mathematical universe rendered live by your graphics card.";
    updateJourneyUi();
    updateHud();
    markMotion();
    showToast("Mandelbrot view reset");
  }

  function pickPreset(announce = true, keepDepth = false) {
    state.presetIndex = (state.presetIndex + 1 + Math.floor(Math.random() * (presets.length - 1))) % presets.length;
    setView(presets[state.presetIndex], announce, keepDepth);
  }

  function enterPortal() {
    state.portalCount += 1;
    pickPreset(false, true);
    ui.portalValue.textContent = String(state.portalCount);
    showToast(`Precision portal ${state.portalCount}: ${state.autoTarget.name}`, 2200);
  }

  function zoomAt(clientX, clientY, factor) {
    const rect = canvas.getBoundingClientRect();
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = 1 - ((clientY - rect.top) / rect.height) * 2;
    const aspect = rect.width / Math.max(rect.height, 1);
    const oldScale = state.scale;
    const nextScale = oldScale.mulNumber(factor);
    const delta = oldScale.sub(nextScale);

    state.centerX = state.centerX.add(delta.mulNumber(nx * aspect));
    state.centerY = state.centerY.add(delta.mulNumber(ny));
    state.scale = nextScale;
    state.sessionDepth = Math.max(0, state.sessionDepth - Math.log10(factor));
    if (state.type === 0 && Math.abs(state.scale.toNumber()) < MIN_PHYSICAL_SCALE) enterPortal();
    markMotion();
    updateHud();
  }

  function panBy(dx, dy) {
    const rect = canvas.getBoundingClientRect();
    const aspect = rect.width / Math.max(rect.height, 1);
    state.centerX = state.centerX.sub(state.scale.mulNumber((dx / rect.width) * 2 * aspect));
    state.centerY = state.centerY.add(state.scale.mulNumber((dy / rect.height) * 2));
    markMotion();
    updateHud();
  }

  function adaptiveIterations() {
    const depth = physicalDepth();
    let value = Math.max(state.iterations, Math.floor(440 + depth * 78));
    if (state.quality === "4k" && state.auto) value = Math.min(value, 760);
    return Math.min(1400, value);
  }

  function drawScene(time) {
    const deep = state.type === 0 && physicalDepth() >= 3.0;
    gl.useProgram(program);
    gl.uniform2f(uniforms.resolution, canvas.width, canvas.height);
    gl.uniform2fv(uniforms.centerX, state.centerX.toFloatPair());
    gl.uniform2fv(uniforms.centerY, state.centerY.toFloatPair());
    gl.uniform2fv(uniforms.scale, state.scale.toFloatPair());
    gl.uniform1i(uniforms.iterations, adaptiveIterations());
    gl.uniform1i(uniforms.type, state.type);
    gl.uniform1i(uniforms.palette, state.palette);
    gl.uniform1f(uniforms.light, state.light);
    gl.uniform1f(uniforms.flow, state.flow);
    gl.uniform1f(uniforms.time, time * 0.001);
    gl.uniform2f(uniforms.julia, state.juliaX, state.juliaY);
    gl.uniform1i(uniforms.precisionMode, deep ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  function render(time) {
    if (!state.exporting) resize();

    if (state.auto && !state.exporting) {
      const elapsed = Math.min(.08, Math.max(.001, (time - state.previousTime) / 1000));
      state.previousTime = time;
      const factor = Math.pow(.43, elapsed);
      state.scale = state.scale.mulNumber(factor);
      state.sessionDepth += -Math.log10(factor);
      if (state.type === 0 && Math.abs(state.scale.toNumber()) < MIN_PHYSICAL_SCALE) enterPortal();
      state.dirty = true;
      updateHud();
    } else {
      state.previousTime = time;
    }

    const flowFrame = state.flow > .02 && time - state.lastFlowFrame > 110;
    if (!state.exporting && (state.dirty || state.auto || flowFrame)) {
      drawScene(time);
      state.dirty = false;
      if (flowFrame) state.lastFlowFrame = time;
    }

    requestAnimationFrame(render);
  }

  function stopJourney(message = "") {
    if (!state.auto) return;
    state.auto = false;
    updateJourneyUi();
    if (message) showToast(message);
  }

  function updateQualityUi() {
    const info = qualityInfo[state.quality];
    ui.qualityTitle.textContent = info[0];
    ui.qualityDescription.textContent = info[1];
    ui.qualityChip.textContent = info[2];
    resize(true);
    markMotion();
  }

  async function export4K() {
    if (state.exporting) return;
    state.exporting = true;
    ui.exportOverlay.classList.add("show");

    await new Promise(resolve => setTimeout(resolve, 70));

    const oldWidth = canvas.width;
    const oldHeight = canvas.height;
    const exportWidth = Math.min(3840, maxViewport[0]);
    const exportHeight = Math.min(2160, maxViewport[1]);

    canvas.width = exportWidth;
    canvas.height = exportHeight;
    gl.viewport(0, 0, exportWidth, exportHeight);
    drawScene(performance.now());
    gl.finish();

    canvas.toBlob(blob => {
      if (blob) {
        const link = document.createElement("a");
        const url = URL.createObjectURL(blob);
        link.href = url;
        link.download = `fractal-infinity-4k-${Date.now()}.png`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
        showToast(`${exportWidth} × ${exportHeight} image saved`, 2400);
      } else {
        showToast("The browser could not create the PNG");
      }

      canvas.width = oldWidth;
      canvas.height = oldHeight;
      gl.viewport(0, 0, oldWidth, oldHeight);
      state.exporting = false;
      ui.exportOverlay.classList.remove("show");
      resize(true);
      state.dirty = true;
    }, "image/png");
  }

  canvas.addEventListener("wheel", event => {
    event.preventDefault();
    stopJourney();
    const factor = Math.exp(Math.max(-180, Math.min(180, event.deltaY)) * .0022);
    zoomAt(event.clientX, event.clientY, factor);
  }, { passive: false });

  canvas.addEventListener("dblclick", event => {
    stopJourney();
    zoomAt(event.clientX, event.clientY, .19);
  });

  canvas.addEventListener("pointerdown", event => {
    canvas.setPointerCapture(event.pointerId);
    state.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    state.dragging = true;
    state.lastPointer = { x: event.clientX, y: event.clientY };
    canvas.classList.add("dragging");
    stopJourney();
  });

  canvas.addEventListener("pointermove", event => {
    if (!state.pointers.has(event.pointerId)) return;
    state.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const points = [...state.pointers.values()];

    if (points.length === 2) {
      const dx = points[0].x - points[1].x;
      const dy = points[0].y - points[1].y;
      const distance = Math.hypot(dx, dy);
      const midpoint = { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 };
      if (state.pinchDistance > 0) zoomAt(midpoint.x, midpoint.y, state.pinchDistance / Math.max(distance, 1));
      state.pinchDistance = distance;
      state.lastPointer = midpoint;
      return;
    }

    if (state.dragging && state.lastPointer) {
      panBy(event.clientX - state.lastPointer.x, event.clientY - state.lastPointer.y);
      state.lastPointer = { x: event.clientX, y: event.clientY };
    }
  });

  function endPointer(event) {
    state.pointers.delete(event.pointerId);
    state.pinchDistance = 0;
    if (state.pointers.size === 0) {
      state.dragging = false;
      state.lastPointer = null;
      canvas.classList.remove("dragging");
    } else {
      state.lastPointer = [...state.pointers.values()][0];
    }
  }

  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);

  ui.brandHome.addEventListener("click", event => { event.preventDefault(); resetView(); });
  ui.settingsBtn.addEventListener("click", openDrawer);
  ui.closeDrawerBtn.addEventListener("click", closeDrawer);
  ui.scrim.addEventListener("click", closeDrawer);

  ui.discoverBtn.addEventListener("click", () => {
    stopJourney();
    pickPreset(true, false);
  });

  ui.journeyBtn.addEventListener("click", () => {
    state.auto = !state.auto;
    if (state.auto) {
      if (physicalDepth() < 1 || Math.abs(state.scale.toNumber()) < MIN_PHYSICAL_SCALE * 20) {
        pickPreset(false, true);
        state.sessionDepth = Math.max(state.sessionDepth, physicalDepth());
      }
      state.previousTime = performance.now();
      setHero(state.autoTarget);
      showToast(`Diving into ${state.autoTarget.name}`);
    } else {
      showToast("Deep zoom paused");
    }
    updateJourneyUi();
  });

  ui.fullscreenBtn.addEventListener("click", async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch {
      showToast("Fullscreen is unavailable here");
    }
  });

  ui.quality.addEventListener("change", () => {
    state.quality = ui.quality.value;
    updateQualityUi();
    showToast(`${qualityInfo[state.quality][0]} enabled`);
  });

  ui.fractalType.addEventListener("change", () => {
    state.type = ui.fractalType.value === "julia" ? 1 : 0;
    ui.juliaPanel.hidden = state.type !== 1;
    stopJourney();
    if (state.type === 1) {
      state.centerX = DoubleFloat.from(0);
      state.centerY = DoubleFloat.from(0);
      state.scale = DoubleFloat.from(1.35);
      state.sessionDepth = 0;
      ui.locationName.textContent = "THE JULIA SET";
      ui.heroTitle.innerHTML = "A different<br>infinity.";
      ui.heroText.textContent = "Shape a Julia set in real time with the studio controls.";
      markMotion();
      updateHud();
    } else {
      resetView();
    }
  });

  ui.palette.addEventListener("change", () => {
    state.palette = palettes[ui.palette.value] ?? 0;
    ui.palettePreview.className = `palette-preview ${ui.palette.value}`;
    state.dirty = true;
  });

  ui.detail.addEventListener("input", () => {
    state.iterations = Number(ui.detail.value);
    ui.detailValue.textContent = ui.detail.value;
    state.dirty = true;
  });

  ui.light.addEventListener("input", () => {
    state.light = Number(ui.light.value) / 100;
    ui.lightValue.textContent = `${ui.light.value}%`;
    state.dirty = true;
  });

  ui.flow.addEventListener("input", () => {
    state.flow = Number(ui.flow.value) / 100;
    ui.flowValue.textContent = `${ui.flow.value}%`;
    state.dirty = true;
  });

  ui.juliaX.addEventListener("input", () => {
    state.juliaX = Number(ui.juliaX.value);
    ui.juliaXValue.textContent = state.juliaX.toFixed(3).replace("-", "−");
    state.dirty = true;
  });

  ui.juliaY.addEventListener("input", () => {
    state.juliaY = Number(ui.juliaY.value);
    ui.juliaYValue.textContent = state.juliaY.toFixed(3).replace("-", "−");
    state.dirty = true;
  });

  ui.resetBtn.addEventListener("click", resetView);

  ui.copyBtn.addEventListener("click", async () => {
    const url = new URL(location.href);
    url.searchParams.set("x", state.centerX.toNumber().toPrecision(16));
    url.searchParams.set("y", state.centerY.toNumber().toPrecision(16));
    url.searchParams.set("s", state.scale.toNumber().toExponential(16));
    url.searchParams.set("f", state.type ? "julia" : "mandelbrot");
    url.searchParams.set("p", ui.palette.value);
    try {
      await navigator.clipboard.writeText(url.toString());
      showToast("Fractal location copied");
    } catch {
      showToast("Could not copy the location");
    }
  });

  ui.exportBtn.addEventListener("click", export4K);

  function toggleCinema() {
    document.body.classList.toggle("cinema");
    closeDrawer();
  }

  ui.cinemaBtn.addEventListener("click", toggleCinema);

  window.addEventListener("keydown", event => {
    const key = event.key.toLowerCase();
    if (key === "r") resetView();
    if (key === "c") toggleCinema();
    if (event.key === " ") {
      event.preventDefault();
      ui.journeyBtn.click();
    }
    if (event.key === "+" || event.key === "=") zoomAt(innerWidth / 2, innerHeight / 2, .72);
    if (event.key === "-") zoomAt(innerWidth / 2, innerHeight / 2, 1.38);
    if (event.key === "Escape") closeDrawer();
  });

  window.addEventListener("resize", () => resize(true));
  window.addEventListener("contextmenu", event => event.preventDefault());

  canvas.addEventListener("webglcontextlost", event => {
    event.preventDefault();
    showToast("Graphics context paused — reload the page", 4000);
  });

  function loadUrlState() {
    const params = new URLSearchParams(location.search);
    const x = Number(params.get("x"));
    const y = Number(params.get("y"));
    const s = Number(params.get("s"));
    const f = params.get("f");
    const p = params.get("p");
    const q = params.get("q");

    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(s) && s > 0) {
      state.centerX = DoubleFloat.from(x);
      state.centerY = DoubleFloat.from(y);
      state.scale = DoubleFloat.from(s);
      state.sessionDepth = physicalDepth();
    }

    if (f === "julia") {
      state.type = 1;
      ui.fractalType.value = "julia";
      ui.juliaPanel.hidden = false;
    }

    if (p && palettes[p] !== undefined) {
      state.palette = palettes[p];
      ui.palette.value = p;
      ui.palettePreview.className = `palette-preview ${p}`;
    }

    if (q && qualityInfo[q]) {
      state.quality = q;
    }
  }

  loadUrlState();
  ui.quality.value = state.quality;
  updateQualityUi();
  updateHud();
  updateJourneyUi();
  resize(true);
  requestAnimationFrame(render);

  setTimeout(() => boot.classList.add("done"), 850);
})();
