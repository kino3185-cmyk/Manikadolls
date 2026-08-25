/**
 * Organza Veils — летящие полупрозрачные вуали на WebGL.
 * Блок Crazy Studio. Отлажен на проекте Venkova.psy (август 2026):
 * «Слои чувств» (сцена из двух вуалей) и полотно у цитаты (полоса-подвал).
 *
 * Ключ блока — материал «летящей органзы»: неоднородная прозрачность
 * строится из ЯРКОСТИ текстуры (в файлах альфа почти всюду высокая,
 * складки отличаются светотенью). Ровное полотно почти невесомое, фон
 * читается насквозь; плотность остаётся на бликах-сгибах и кромках.
 * Простое снижение opacity даёт «белёсую массу» — не делать так.
 *
 * Ноль зависимостей, ноль сборщиков: ES-модуль + два webp.
 * Подробности и грабли — README.md; порядок встройки — FRAGMENT.md.
 */

/** Волна, дрейф и перелив — дословно из утверждённой версии QuoteVeil. */
const VERTEX = `
attribute vec2 corner;
uniform vec2 uCanvas;
uniform vec2 uCenter;
uniform vec2 uSize;
uniform float uAngle;
varying vec2 vUv;

void main() {
  vUv = corner + 0.5;
  float c = cos(uAngle);
  float s = sin(uAngle);
  vec2 p = vec2(corner.x * c - corner.y * s, corner.x * s + corner.y * c) * uSize + uCenter;
  vec2 clip = (p / uCanvas) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}
`

const FRAGMENT = `
precision highp float;

uniform sampler2D uTex;
uniform float uTime;
uniform float uPhase;
uniform float uOpacity;
uniform float uFlow;
uniform vec3 uTint;
uniform vec4 uMat;
varying vec2 vUv;

void main() {
  // Внутренняя волна: ткань меняет форму, включая силуэт.
  vec2 wave = vec2(
    0.026 * sin(vUv.y * 7.0 + uTime * 0.43 + uPhase)
      + 0.010 * sin(vUv.y * 17.0 - uTime * 0.27 + uPhase * 2.0),
    0.020 * sin(vUv.x * 6.0 + uTime * 0.32 + uPhase)
      + 0.008 * cos(vUv.x * 14.0 + uTime * 0.24)
  );
  // Текстуры предумноженные, блендинг ONE / ONE_MINUS_SRC_ALPHA.
  vec4 c = texture2D(uTex, vUv + wave);

  // Деликатная унификация тона; страховка «цвет <= прозрачность».
  c.rgb = min(c.rgb * uTint, vec3(c.a));

  // Материал «летящей органзы»: плотность из ЯРКОСТИ (uMat = kLow, kHigh,
  // порогНиз, порогВерх). Родной вид ткани — uMat = (1, 1, 0, 1).
  float lum = dot(c.rgb, vec3(0.299, 0.587, 0.114)) / max(c.a, 0.0001);
  float body = smoothstep(uMat.z, uMat.w, lum);
  float k = mix(uMat.x, uMat.y, body);
  // Перелив прозрачности: просвет медленно гуляет, ткань «летит».
  k *= 1.0 - uFlow * 0.12 + uFlow * 0.12 * sin(vUv.x * 5.0 + vUv.y * 3.0 + uTime * 0.35 + uPhase);
  c *= k;

  // Внутреннее преломление: тёпло-холодный отсвет гуляет по волокну.
  float ref = uFlow * sin(vUv.x * 9.0 - vUv.y * 6.0 + uTime * 0.28 + uPhase * 1.7);
  c.rgb *= vec3(1.0 + 0.04 * ref, 1.0 + 0.02 * ref, 1.0 - 0.03 * ref);
  c.rgb = min(c.rgb, vec3(c.a));

  gl_FragColor = c * uOpacity;
}
`

const compile = (gl, type, source) => {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader
  console.error('[organza-veils] шейдер не скомпилировался:', gl.getShaderInfoLog(shader))
  return null
}

const loadImage = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })

/**
 * Квад по видимой ткани (fabric — границы лоскута внутри файла).
 * Якорь по верху (top) — низ свободно уходит за кромку, срезы верхом
 * исключены; или по низу (bottom) — для сцен, где ткань висит в кадре.
 */
const layout = (v, img, W, H, ratio) => {
  const f = v.fabric
  const quadW = (v.w * W) / (f.fx1 - f.fx0)
  const quadH = ((quadW * img.naturalHeight) / img.naturalWidth) * (v.squash ?? 1)
  const fx0 = v.flip ? 1 - f.fx1 : f.fx0
  const fx1 = v.flip ? 1 - f.fx0 : f.fx1
  const cx =
    v.left != null
      ? v.left * W - fx0 * quadW + quadW / 2
      : (1 - (v.right ?? 0)) * W - fx1 * quadW + quadW / 2
  const cy =
    (v.top != null
      ? v.top * H - f.fy0 * quadH + quadH / 2
      : (1 - (v.bottom ?? 0)) * H - f.fy1 * quadH + quadH / 2) + (v.dy ?? 0) * ratio
  return { quadW: v.flip ? -quadW : quadW, quadH, cx, cy }
}

/**
 * Поднимает вуали в host (host должен быть position: relative/absolute;
 * канвас растягивается на весь host). Возвращает функцию остановки.
 *
 * options.veils — массив лоскутов, поля см. README.md.
 * options.phase — общая фаза по умолчанию (одна на полотно из нескольких
 * лоскутов — щели между ними не открываются; у самостоятельных лоскутов
 * задавайте свою phase каждому).
 */
export function initOrganzaVeils(host, options) {
  const veils = options.veils
  const basePhase = options.phase ?? 0.9
  let dead = false
  let frame = 0
  let observer = null
  let onResize = null
  const canvas = document.createElement('canvas')

  ;(async () => {
    let images
    try {
      images = await Promise.all(veils.map((v) => loadImage(v.src)))
    } catch {
      return // канвас пуст, страница живёт дальше
    }
    if (dead) return

    canvas.className = 'organza-veils'
    canvas.setAttribute('aria-hidden', 'true')
    canvas.style.cssText = 'display:block;width:100%;height:100%;pointer-events:none'
    host.appendChild(canvas)
    const gl = canvas.getContext('webgl', {
      alpha: true,
      antialias: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'low-power',
    })
    if (!gl) return

    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX)
    const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT)
    const program = gl.createProgram()
    if (!vertex || !fragment || !program) return
    gl.attachShader(program, vertex)
    gl.attachShader(program, fragment)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return
    gl.useProgram(program)

    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5]),
      gl.STATIC_DRAW,
    )
    const corner = gl.getAttribLocation(program, 'corner')
    gl.enableVertexAttribArray(corner)
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0)

    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)

    images.forEach((img, i) => {
      gl.activeTexture(gl.TEXTURE0 + i)
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img)
    })

    const u = {}
    for (const name of ['uCanvas', 'uCenter', 'uSize', 'uAngle', 'uTime', 'uPhase', 'uOpacity', 'uFlow', 'uTint', 'uMat', 'uTex']) {
      u[name] = gl.getUniformLocation(program, name)
    }

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      const width = Math.max(1, Math.round(canvas.clientWidth * ratio))
      const height = Math.max(1, Math.round(canvas.clientHeight * ratio))
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
        gl.viewport(0, 0, width, height)
        gl.uniform2f(u.uCanvas, width, height)
      }
    }

    const draw = (t) => {
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      const ratio = Math.min(window.devicePixelRatio || 1, 2)

      veils.forEach((v, i) => {
        const img = images[i]
        const W = canvas.width
        const H = canvas.height
        const d = v.drift ?? 0.22
        const ph = v.phase ?? basePhase
        const p = layout(v, img, W, H, ratio)

        const px = p.cx + d * (0.02 * Math.sin(t * 0.06 + ph) + 0.01 * Math.sin(t * 0.03 + ph * 3.0)) * W
        const py = p.cy + d * (0.016 * Math.sin(t * 0.05 + ph * 2.0) + 0.008 * Math.cos(t * 0.023 + ph)) * H
        const angle = (v.angle ?? 0) + 0.014 * d * Math.sin(t * 0.04 + ph)
        const opacity = (v.opacity ?? 1) * (0.97 + 0.03 * Math.sin(t * 0.07 + ph))
        const tint = v.tint ?? [1, 1, 1]
        const mat = v.mat ?? [1, 1, 0, 1]

        gl.activeTexture(gl.TEXTURE0 + i)
        gl.uniform1i(u.uTex, i)
        gl.uniform2f(u.uCenter, px, py)
        gl.uniform2f(u.uSize, p.quadW, p.quadH)
        gl.uniform1f(u.uAngle, angle)
        gl.uniform1f(u.uTime, t)
        gl.uniform1f(u.uPhase, ph)
        gl.uniform1f(u.uOpacity, opacity)
        gl.uniform1f(u.uFlow, v.flow ?? 1)
        gl.uniform3f(u.uTint, tint[0], tint[1], tint[2])
        gl.uniform4f(u.uMat, mat[0], mat[1], mat[2], mat[3])
        gl.drawArrays(gl.TRIANGLES, 0, 6)
      })
    }

    resize()
    draw(0)

    // Ручной тик для проверки со скрытых вкладок (rAF там заморожен).
    if (new URLSearchParams(window.location.search).has('debug')) {
      window.__veilTick = (t) => {
        resize()
        draw(t)
      }
    }

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    let running = true
    const start = performance.now()
    const loop = () => {
      resize()
      draw((performance.now() - start) / 1000)
      frame = requestAnimationFrame(loop)
    }
    loop()

    observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting === running) return
        running = entry.isIntersecting
        if (running) loop()
        else cancelAnimationFrame(frame)
      },
      { threshold: 0 },
    )
    observer.observe(canvas)

    onResize = () => resize()
    window.addEventListener('resize', onResize)
  })()

  return () => {
    dead = true
    cancelAnimationFrame(frame)
    observer?.disconnect()
    if (onResize) window.removeEventListener('resize', onResize)
    canvas.remove()
  }
}

/** Границы видимой ткани внутри файлов комплекта (замер по альфе). */
export const FABRIC = {
  'veil-1': { fx0: 0.088, fy0: 0.275, fx1: 0.941, fy1: 0.855 },
  'veil-2': { fx0: 0.071, fy0: 0.204, fx1: 0.898, fy1: 0.805 },
}
