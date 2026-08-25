import { useEffect, useRef } from 'react'
import { reducedMotion } from '../../lib/motion'

/**
 * Полотно органзы внизу цитаты — живые WebGL-вуали, те же, что в «Слоях
 * чувств»: настоящая прозрачность, волна в шейдере, мягкий полёт.
 *
 * Характер материала — родной, из удачного варианта: шейдер ткань не
 * обрабатывает (никаких кривых прозрачности и молочных подъёмов, они
 * убивали воздушность), только деликатная унификация тона, чтобы
 * кремовая и зелёная читались одним полотном. Геометрия — по
 * утверждённой композиции: массы слева и справа, в центре мягкая
 * впадина; якорь по верху ткани — срезы исключены.
 */
type VeilSpec = {
  src: string
  /** Ширина видимой ткани, в долях ширины полосы. */
  w: number
  left?: number
  right?: number
  /**
   * ВЕРХ видимой ткани, в долях высоты полосы. Низ всегда свободно
   * уходит за нижний край — так лоскут никогда не срезается верхом.
   */
  top: number
  angle: number
  /** Вертикальное сжатие силуэта; близко к 1 — родные пропорции. */
  squash: number
  flip?: boolean
  fabric: { fx0: number; fy0: number; fx1: number; fy1: number }
  /** Деликатная унификация тона к крему; ≤~1, живой цвет не давим. */
  tint: [number, number, number]
  opacity: number
  drift: number
}

/**
 * Фаза дрейфа и волны одна на всё полотно: лоскуты смещаются и волнуются
 * как одно целое — щели между ними не открываются ни в какой момент,
 * и ткань читается единым материалом, а не набором кусков.
 */
const PHASE = 0.9

// Слоёв ровно три и почти без перекрытий по плотной ткани: стопка слоёв
// складывала альфы в глухую массу — из-за этого материал читался тюлем.
// Одна вуаль в одном месте, как в «Слоях чувств», + прибранная плотность:
// фон читается сквозь ткань, просветы у кромки — свойство органзы.
const VEILS: VeilSpec[] = [
  // Левая масса — кремовая, крупные складки, уходит за левый и нижний края.
  {
    // Зеркалим: высокий пик кремовой уходит к левому краю, хвост к центру
    // опускается — впадина в середине остаётся чистой.
    src: './images/veil-1.webp',
    w: 0.7,
    left: -0.22,
    top: 0.1,
    angle: -0.06,
    squash: 0.85,
    flip: true,
    fabric: { fx0: 0.088, fy0: 0.275, fx1: 0.941, fy1: 0.855 },
    tint: [1.0, 0.995, 0.975],
    opacity: 1.0,
    drift: 0.22,
  },
  // Правая масса — зелёная: родная прозрачность, лёгкий шалфейный оттенок.
  {
    src: './images/veil-2.webp',
    w: 0.66,
    right: -0.1,
    // Запас сверху под волну и дрейф (при top 0 кромку срезало на пиках
    // фазы) + воздух над подписью: её зона задевалась левым хвостом.
    top: 0.095,
    angle: 0.06,
    squash: 0.85,
    fabric: { fx0: 0.071, fy0: 0.204, fx1: 0.898, fy1: 0.805 },
    tint: [1.02, 1.0, 0.975],
    opacity: 1.0,
    drift: 0.22,
  },
  // Центральная связка — ниже и прозрачнее всех: мягкая впадина.
  {
    src: './images/veil-1.webp',
    w: 0.6,
    left: 0.24,
    // Ниже боковых масс: держит 60+px воздуха под подписью на любой фазе.
    top: 0.64,
    angle: 0.03,
    squash: 0.75,
    flip: true,
    fabric: { fx0: 0.088, fy0: 0.275, fx1: 0.941, fy1: 0.855 },
    tint: [1.0, 0.995, 0.975],
    opacity: 0.85,
    drift: 0.22,
  },
]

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
uniform vec3 uTint;
varying vec2 vUv;

void main() {
  // Волна вуалей «Слоёв чувств», чуть спокойнее.
  vec2 wave = vec2(
    0.026 * sin(vUv.y * 7.0 + uTime * 0.43 + uPhase)
      + 0.010 * sin(vUv.y * 17.0 - uTime * 0.27 + uPhase * 2.0),
    0.020 * sin(vUv.x * 6.0 + uTime * 0.32 + uPhase)
      + 0.008 * cos(vUv.x * 14.0 + uTime * 0.24)
  );
  vec4 c = texture2D(uTex, vUv + wave);

  // Деликатная унификация тона (зелёная — к жемчугу), цвет живёт внутри.
  c.rgb = min(c.rgb * uTint, vec3(c.a));

  // Живая неоднородная прозрачность (правка владельца). В текстурах альфа
  // почти всюду высокая — складки отличаются светотенью, не прозрачностью.
  // Поэтому плотность строим из ЯРКОСТИ: светлые блики-сгибы читаются
  // сильнее, ровное полотно уходит в почти-прозрачное, фон просвечивает
  // сквозь всю ткань. Кромки не размываются: форма альфы сохраняется.
  float lum = dot(c.rgb, vec3(0.299, 0.587, 0.114)) / max(c.a, 0.0001);
  float body = smoothstep(0.62, 0.98, lum);
  float k = mix(0.1, 0.72, body);
  // Лёгкий перелив прозрачности по полотну — ткань «летит», просвет
  // медленно гуляет; амплитуда мала, в дым не уходит.
  k *= 0.88 + 0.12 * sin(vUv.x * 5.0 + vUv.y * 3.0 + uTime * 0.35 + uPhase);
  c *= k;

  // Внутреннее преломление: тёпло-холодный отсвет медленно гуляет по
  // волокну — ткань объёмная и живая, а не плоский слой.
  float ref = sin(vUv.x * 9.0 - vUv.y * 6.0 + uTime * 0.28 + uPhase * 1.7);
  c.rgb *= vec3(1.0 + 0.04 * ref, 1.0 + 0.02 * ref, 1.0 - 0.03 * ref);
  c.rgb = min(c.rgb, vec3(c.a));

  gl_FragColor = c * uOpacity;
}
`

const compile = (gl: WebGLRenderingContext, type: number, source: string) => {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader
  console.error('[QuoteVeil] шейдер не скомпилировался:', gl.getShaderInfoLog(shader))
  return null
}

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })

/** Квад по видимой ткани; якорь — ВЕРХ ткани, низ уходит за кромку. */
const layout = (v: VeilSpec, img: HTMLImageElement, W: number, H: number) => {
  const f = v.fabric
  const quadW = (v.w * W) / (f.fx1 - f.fx0)
  const quadH = ((quadW * img.naturalHeight) / img.naturalWidth) * v.squash
  const fx0 = v.flip ? 1 - f.fx1 : f.fx0
  const fx1 = v.flip ? 1 - f.fx0 : f.fx1
  const cx =
    v.left != null
      ? v.left * W - fx0 * quadW + quadW / 2
      : (1 - (v.right ?? 0)) * W - fx1 * quadW + quadW / 2
  const cy = v.top * H - f.fy0 * quadH + quadH / 2
  return { quadW: v.flip ? -quadW : quadW, quadH, cx, cy }
}

export function QuoteVeil() {
  const host = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const root = host.current
    if (!root) return

    let dead = false
    let frame = 0
    let cleanup: (() => void) | undefined

    ;(async () => {
      let images: HTMLImageElement[]
      try {
        images = await Promise.all(VEILS.map((v) => loadImage(v.src)))
      } catch {
        return
      }
      if (dead) return

      const canvas = document.createElement('canvas')
      canvas.className = 'quote__veil'
      canvas.setAttribute('aria-hidden', 'true')
      root.appendChild(canvas)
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

      const u = {
        canvas: gl.getUniformLocation(program, 'uCanvas'),
        center: gl.getUniformLocation(program, 'uCenter'),
        size: gl.getUniformLocation(program, 'uSize'),
        angle: gl.getUniformLocation(program, 'uAngle'),
        time: gl.getUniformLocation(program, 'uTime'),
        phase: gl.getUniformLocation(program, 'uPhase'),
        opacity: gl.getUniformLocation(program, 'uOpacity'),
        tint: gl.getUniformLocation(program, 'uTint'),
        tex: gl.getUniformLocation(program, 'uTex'),
      }

      const resize = () => {
        const ratio = Math.min(window.devicePixelRatio || 1, 2)
        const width = Math.max(1, Math.round(canvas.clientWidth * ratio))
        const height = Math.max(1, Math.round(canvas.clientHeight * ratio))
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width
          canvas.height = height
          gl.viewport(0, 0, width, height)
          gl.uniform2f(u.canvas, width, height)
        }
      }

      const draw = (t: number) => {
        gl.clearColor(0, 0, 0, 0)
        gl.clear(gl.COLOR_BUFFER_BIT)

        VEILS.forEach((v, i) => {
          const img = images[i]
          const W = canvas.width
          const H = canvas.height
          const d = v.drift
          const p = layout(v, img, W, H)

          const px = p.cx + d * (0.02 * Math.sin(t * 0.06 + PHASE) + 0.01 * Math.sin(t * 0.03 + PHASE * 3.0)) * W
          const py = p.cy + d * (0.016 * Math.sin(t * 0.05 + PHASE * 2.0) + 0.008 * Math.cos(t * 0.023 + PHASE)) * H
          const angle = v.angle + 0.014 * d * Math.sin(t * 0.04 + PHASE)
          const opacity = v.opacity * (0.97 + 0.03 * Math.sin(t * 0.07 + PHASE))

          gl.activeTexture(gl.TEXTURE0 + i)
          gl.uniform1i(u.tex, i)
          gl.uniform2f(u.center, px, py)
          gl.uniform2f(u.size, p.quadW, p.quadH)
          gl.uniform1f(u.angle, angle)
          gl.uniform1f(u.time, t)
          gl.uniform1f(u.phase, PHASE)
          gl.uniform1f(u.opacity, opacity)
          gl.uniform3f(u.tint, v.tint[0], v.tint[1], v.tint[2])
          gl.drawArrays(gl.TRIANGLES, 0, 6)
        })
      }

      resize()
      draw(0)

      // Ручной тик для проверки с сервера (rAF в скрытой вкладке заморожен).
      if (new URLSearchParams(window.location.search).has('emodebug')) {
        ;(window as unknown as Record<string, unknown>).__quoteVeilTick = (t: number) => {
          resize()
          draw(t)
        }
      }

      if (reducedMotion()) return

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
      observer.observe(canvas)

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
      root.replaceChildren()
    }
  }, [])

  return <div className="quote__veil-host" ref={host} aria-hidden="true" />
}
