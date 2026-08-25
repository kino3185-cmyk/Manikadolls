import { useEffect, useRef } from 'react'
import { reducedMotion } from '../../lib/motion'
import './Silk.scss'

/**
 * Летящие вуали «Слоёв чувств» — финальная композиция владельца.
 *
 * Единая сцена вокруг карточки, а не три самостоятельных лоскута:
 * кремовая слева сверху и шалфейная справа — целиком ЗА карточкой,
 * розовая вдоль низа — за карточкой, и только узкий фрагмент её верхней
 * складки рисуется на втором холсте ПОВЕРХ карточки (полоса не выше
 * ~30 px у нижнего края, маска ставится снаружи через clip-path —
 * см. Emotions.tsx). Текст ткань не пересекает никогда.
 *
 * Координаты заданы по видимой ткани (fabric — границы лоскута внутри
 * текстуры, замер scripts/probe-fabric-bbox.cjs): прозрачные поля файлов
 * на раскладку не влияют.
 *
 * Оба холста рисует один цикл с одним временем — передний фрагмент розовой
 * совпадает с задней копией пиксель в пиксель.
 */
type VeilSpec = {
  src: string
  /** Ширина видимой ткани, в долях ширины сцены. */
  w: number
  /** Базовый наклон, рад. */
  angle: number
  /** Края видимой ткани, в долях сцены (bottom < 0 — уходит за нижний край). */
  left?: number
  right?: number
  top?: number
  bottom?: number
  /** Границы ткани внутри текстуры, в долях файла. */
  fabric: { fx0: number; fy0: number; fx1: number; fy1: number }
  /** Вертикальная поправка, px (минус — вверх). */
  dy?: number
  opacity: number
  phase: number
  drift: number
  /**
   * Материал [kLow, kHigh, порогНиз, порогВерх] — неоднородная прозрачность
   * из яркости, формула из полотна цитаты: ровное полотно почти невесомое,
   * плотность остаётся на бликах-сгибах. [1, 1, 0, 1] — родной вид без
   * обработки (зелёная и так летит).
   */
  mat: [number, number, number, number]
}

const VEILS: VeilSpec[] = [
  {
    src: './images/veil-1.webp', // кремовая: слева сверху, поднята на 50 px
    w: 0.41,
    angle: -0.052,
    left: 0.06,
    top: 0.125,
    dy: -50,
    fabric: { fx0: 0.088, fy0: 0.275, fx1: 0.941, fy1: 0.855 },
    opacity: 0.97,
    phase: 0,
    drift: 0.5,
    // Кремовая была плотнее зелёной — облегчаем до летящей органзы.
    mat: [0.3, 0.95, 0.5, 0.92],
  },
  {
    src: './images/veil-2.webp', // шалфейная: справа, опущена на 100 px
    w: 0.4,
    angle: 0.052,
    right: 0.04,
    top: 0.285,
    dy: 100,
    fabric: { fx0: 0.071, fy0: 0.204, fx1: 0.898, fy1: 0.805 },
    opacity: 0.98,
    phase: 2.1,
    drift: 0.5,
    mat: [1, 1, 0, 1],
  },
  // Розовой нет — финальное решение владельца. Кремовая выше, шалфейная
  // ниже: композиция строится на большой диагонали из двух тканей.
]

const VERTEX = `
attribute vec2 corner;      // -0.5..0.5
uniform vec2 uCanvas;
uniform vec2 uCenter;       // px
uniform vec2 uSize;         // px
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
uniform vec4 uMat;
varying vec2 vUv;

void main() {
  // Внутренняя волна лоскута: ткань меняет форму, включая силуэт.
  vec2 wave = vec2(
    0.030 * sin(vUv.y * 7.0 + uTime * 0.51 + uPhase)
      + 0.012 * sin(vUv.y * 17.0 - uTime * 0.32 + uPhase * 2.0),
    0.024 * sin(vUv.x * 6.0 + uTime * 0.38 + uPhase)
      + 0.010 * cos(vUv.x * 14.0 + uTime * 0.29)
  );
  // Текстуры предумноженные, блендинг ONE / ONE_MINUS_SRC_ALPHA.
  vec4 c = texture2D(uTex, vUv + wave);
  // Страховка «цвет ≤ прозрачность» от кодекового мусора в прозрачном.
  c.rgb = min(c.rgb, vec3(c.a));

  // Неоднородная прозрачность из яркости (uMat = kLow, kHigh, пороги) —
  // формула полотна цитаты: фон читается сквозь ровное полотно, плотность
  // живёт на бликах-сгибах. Для родного вида ткани uMat = (1, 1, 0, 1).
  float lum = dot(c.rgb, vec3(0.299, 0.587, 0.114)) / max(c.a, 0.0001);
  float body = smoothstep(uMat.z, uMat.w, lum);
  c *= mix(uMat.x, uMat.y, body);

  gl_FragColor = c * uOpacity;
}
`

const compile = (gl: WebGLRenderingContext, type: number, source: string) => {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader
  console.error('[Silk] шейдер не скомпилировался:', gl.getShaderInfoLog(shader))
  return null
}

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })

type Layer = {
  canvas: HTMLCanvasElement
  gl: WebGLRenderingContext
  u: Record<string, WebGLUniformLocation | null>
  indices: number[]
}

/** Позиция и размер квада так, чтобы края ВИДИМОЙ ткани легли по спецификации. */
const layout = (v: VeilSpec, img: HTMLImageElement, W: number, H: number) => {
  const f = v.fabric
  const quadW = (v.w * W) / (f.fx1 - f.fx0)
  const quadH = (quadW * img.naturalHeight) / img.naturalWidth
  const cx =
    v.left != null
      ? v.left * W - f.fx0 * quadW + quadW / 2
      : (1 - (v.right ?? 0)) * W - f.fx1 * quadW + quadW / 2
  const cy =
    (v.top != null
      ? v.top * H - f.fy0 * quadH + quadH / 2
      : (1 - (v.bottom ?? 0)) * H - f.fy1 * quadH + quadH / 2) + (v.dy ?? 0)
  return { quadW, quadH, cx, cy }
}

export function Silk() {
  const host = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const root = host.current
    if (!root) return

    let dead = false
    let frame = 0
    let cleanup: (() => void) | undefined
    const layers: Layer[] = []

    const makeLayer = (className: string, indices: number[]): Layer | null => {
      const canvas = document.createElement('canvas')
      canvas.className = className
      canvas.setAttribute('aria-hidden', 'true')
      root.appendChild(canvas)
      const gl = canvas.getContext('webgl', {
        alpha: true,
        antialias: false,
        premultipliedAlpha: true,
        preserveDrawingBuffer: true,
        powerPreference: 'low-power',
      })
      if (!gl) return null
      return { canvas, gl, u: {}, indices }
    }

    ;(async () => {
      let images: HTMLImageElement[]
      try {
        images = await Promise.all(VEILS.map((v) => loadImage(v.src)))
      } catch {
        return // холсты остаются пустыми, виден статичный фон
      }
      if (dead) return

      const back = makeLayer('silk', VEILS.map((_, i) => i))
      for (const layer of [back]) {
        if (!layer) continue
        const { gl } = layer

        const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX)
        const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT)
        const program = gl.createProgram()
        if (!vertex || !fragment || !program) continue
        gl.attachShader(program, vertex)
        gl.attachShader(program, fragment)
        gl.linkProgram(program)
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) continue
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

        layer.u = {
          canvas: gl.getUniformLocation(program, 'uCanvas'),
          center: gl.getUniformLocation(program, 'uCenter'),
          size: gl.getUniformLocation(program, 'uSize'),
          angle: gl.getUniformLocation(program, 'uAngle'),
          time: gl.getUniformLocation(program, 'uTime'),
          phase: gl.getUniformLocation(program, 'uPhase'),
          opacity: gl.getUniformLocation(program, 'uOpacity'),
          mat: gl.getUniformLocation(program, 'uMat'),
          tex: gl.getUniformLocation(program, 'uTex'),
        }
        layers.push(layer)
      }
      if (!layers.length) return

      const resize = () => {
        for (const layer of layers) {
          const ratio = Math.min(window.devicePixelRatio || 1, 2)
          const width = Math.max(1, Math.round(layer.canvas.clientWidth * ratio))
          const height = Math.max(1, Math.round(layer.canvas.clientHeight * ratio))
          if (layer.canvas.width !== width || layer.canvas.height !== height) {
            layer.canvas.width = width
            layer.canvas.height = height
            layer.gl.viewport(0, 0, width, height)
            layer.gl.uniform2f(layer.u.canvas, width, height)
          }
        }
      }

      // Оба холста рисуются одним временем — копии розовой всегда совпадают.
      const draw = (t: number) => {
        for (const layer of layers) {
          const { gl, u } = layer
          gl.clearColor(0, 0, 0, 0)
          gl.clear(gl.COLOR_BUFFER_BIT)

          for (const i of layer.indices) {
            const v = VEILS[i]
            const img = images[i]
            const W = layer.canvas.width
            const H = layer.canvas.height
            const d = v.drift
            const ph = v.phase
            const p = layout(v, img, W, H)

            const px = p.cx + d * (0.024 * Math.sin(t * 0.07 + ph) + 0.012 * Math.sin(t * 0.034 + ph * 3.0)) * W
            const py = p.cy + d * (0.02 * Math.sin(t * 0.056 + ph * 2.0) + 0.01 * Math.cos(t * 0.026 + ph)) * H
            const angle = v.angle + 0.04 * d * Math.sin(t * 0.045 + ph)
            const opacity = v.opacity * (0.94 + 0.06 * Math.sin(t * 0.083 + ph * 1.7))

            gl.activeTexture(gl.TEXTURE0 + i)
            gl.uniform1i(u.tex, i)
            gl.uniform2f(u.center, px, py)
            gl.uniform2f(u.size, p.quadW, p.quadH)
            gl.uniform1f(u.angle, angle)
            gl.uniform1f(u.time, t)
            gl.uniform1f(u.phase, ph)
            gl.uniform1f(u.opacity, opacity)
            gl.uniform4f(u.mat, v.mat[0], v.mat[1], v.mat[2], v.mat[3])
            gl.drawArrays(gl.TRIANGLES, 0, 6)
          }
        }
      }

      resize()
      draw(0)

      // Ручной тик для проверки с сервера: в скрытой вкладке rAF заморожен.
      if (new URLSearchParams(window.location.search).has('emodebug')) {
        ;(window as unknown as Record<string, unknown>).__silkTick = (t: number) => {
          resize()
          draw(t)
        }
      }

      if (reducedMotion()) return // один статичный кадр

      let running = true
      const start = performance.now()
      const loop = () => {
        resize()
        draw((performance.now() - start) / 1000)
        frame = requestAnimationFrame(loop)
      }
      loop()

      const observer = new IntersectionObserver(
        ([entry]) => {
          if (entry.isIntersecting === running) return
          running = entry.isIntersecting
          if (running) loop()
          else cancelAnimationFrame(frame)
        },
        { threshold: 0 },
      )
      observer.observe(layers[0].canvas)

      const onResize = () => resize()
      window.addEventListener('resize', onResize)
      cleanup = () => {
        observer.disconnect()
        window.removeEventListener('resize', onResize)
      }
    })()

    return () => {
      dead = true
      cancelAnimationFrame(frame)
      cleanup?.()
      layers.forEach((l) => l.canvas.remove())
    }
  }, [])

  return <div className="silk-host" ref={host} aria-hidden="true" />
}
