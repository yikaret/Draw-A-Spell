import React, { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import type { ImpactBurst } from './PixiImpactOverlay'

export type RealmElement = 'Air' | 'Earth' | 'Fire' | 'Water'

export type ThreeBattlefieldTile = {
  column: number
  row: number
  elements: RealmElement[]
  controller: number | null
  occupied: number
  rubble?: boolean
  fogged?: boolean
}

type ThreeBattlefieldProps = {
  columns: number
  rows: number
  tiles: ThreeBattlefieldTile[]
  bursts: ImpactBurst[]
  region: string
  activePlayer: number
  reducedMotion?: boolean
  isImpact?: boolean
  className?: string
}

type PulseObject = THREE.Object3D & {
  userData: {
    phase?: number
    baseOpacity?: number
    baseScaleX?: number
    baseScaleY?: number
  }
}

type ActiveBurst = {
  id: number
  startedAt: number
  duration: number
  group: THREE.Group
  rings: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>[]
  ringBaseSize: number
  core: THREE.Sprite
  coreBaseSize: number
  particles?: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>
  velocities?: Float32Array
  beam?: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>
  beamGlow?: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>
  beamCurve?: THREE.QuadraticBezierCurve3
  beamHead?: THREE.Sprite
}

type Runtime = {
  host: HTMLDivElement
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.OrthographicCamera
  composer: EffectComposer
  bloom: UnrealBloomPass
  backgroundMaterial: THREE.ShaderMaterial
  boardGroup: THREE.Group
  tileGroup: THREE.Group
  ambientGroup: THREE.Group
  ambientPoints: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>
  glowTexture: THREE.CanvasTexture
  pulseObjects: PulseObject[]
  bursts: Map<number, ActiveBurst>
  seenBurstIds: Set<number>
  raf: number | null
  observer: ResizeObserver | null
  worldWidth: number
  worldHeight: number
  width: number
  height: number
  disposed: boolean
  lastFrameAt: number
  impactEnergy: number
  visualSignature: string
}

type LatestProps = Required<Pick<ThreeBattlefieldProps, 'columns' | 'rows' | 'region' | 'activePlayer'>> &
  Pick<ThreeBattlefieldProps, 'tiles' | 'bursts' | 'reducedMotion' | 'isImpact'>

const WORLD_HEIGHT = 10
const SafeResizeObserver: typeof ResizeObserver | null =
  typeof ResizeObserver === 'undefined' ? null : ResizeObserver

const VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform float uImpact;
  uniform vec3 uDeep;
  uniform vec3 uMid;
  uniform vec3 uGlow;
  varying vec2 vUv;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float value = 0.0;
    float amplitude = 0.52;
    for (int i = 0; i < 5; i++) {
      value += amplitude * noise(p);
      p = p * 2.03 + vec2(4.7, 8.2);
      amplitude *= 0.48;
    }
    return value;
  }

  void main() {
    vec2 centered = vUv - 0.5;
    float time = uTime * 0.075;
    float mistA = fbm(vUv * 4.1 + vec2(time, -time * 0.62));
    float mistB = fbm(vUv * 7.4 + vec2(-time * 0.45, time * 0.8));
    float current = sin((vUv.x + mistA * 0.22) * 19.0 - uTime * 0.32) * 0.5 + 0.5;
    float radial = 1.0 - smoothstep(0.06, 0.78, length(centered));

    vec3 color = mix(uDeep, uMid, mistA * 0.66 + radial * 0.16);
    color += uGlow * (mistB * mistB * 0.17 + current * 0.035);
    color += uGlow * uImpact * radial * 0.42;

    float vignette = smoothstep(0.88, 0.22, length(centered * vec2(1.0, 1.16)));
    color *= 0.7 + vignette * 0.42;
    gl_FragColor = vec4(color, 1.0);
  }
`

const elementColor = (element?: RealmElement): THREE.Color => {
  if (element === 'Air') return new THREE.Color('#d9f5ff')
  if (element === 'Earth') return new THREE.Color('#d69a55')
  if (element === 'Fire') return new THREE.Color('#ff6a35')
  if (element === 'Water') return new THREE.Color('#38bdf8')
  return new THREE.Color('#8be5c2')
}

const regionPalette = (region: string, activePlayer: number) => {
  const normalized = `${region}`.toLowerCase()
  if (normalized === 'underground') {
    return {
      deep: new THREE.Color('#070504'),
      mid: new THREE.Color('#21130b'),
      glow: new THREE.Color('#f0a35c'),
    }
  }
  if (normalized === 'underwater') {
    return {
      deep: new THREE.Color('#020a14'),
      mid: new THREE.Color('#063957'),
      glow: new THREE.Color('#47d7ff'),
    }
  }
  if (normalized === 'void') {
    return {
      deep: new THREE.Color('#05030d'),
      mid: new THREE.Color('#211144'),
      glow: new THREE.Color('#c997ff'),
    }
  }
  return activePlayer === 2
    ? {
        deep: new THREE.Color('#09060a'),
        mid: new THREE.Color('#29141d'),
        glow: new THREE.Color('#ff8b72'),
      }
    : {
        deep: new THREE.Color('#03090d'),
        mid: new THREE.Color('#0b2830'),
        glow: new THREE.Color('#75e5c0'),
      }
}

const makeGlowTexture = () => {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const context = canvas.getContext('2d')
  if (context) {
    const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64)
    gradient.addColorStop(0, 'rgba(255,255,255,1)')
    gradient.addColorStop(0.15, 'rgba(255,255,255,.92)')
    gradient.addColorStop(0.45, 'rgba(255,255,255,.3)')
    gradient.addColorStop(1, 'rgba(255,255,255,0)')
    context.fillStyle = gradient
    context.fillRect(0, 0, 128, 128)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

const disposeMaterial = (material: THREE.Material | THREE.Material[]) => {
  const materials = Array.isArray(material) ? material : [material]
  for (const current of materials) current.dispose()
}

const disposeGroup = (group: THREE.Object3D) => {
  group.traverse((object) => {
    const candidate = object as THREE.Mesh
    candidate.geometry?.dispose?.()
    if (candidate.material) disposeMaterial(candidate.material)
  })
  group.clear()
}

const setCameraBounds = (runtime: Runtime, width: number, height: number) => {
  runtime.width = Math.max(1, width)
  runtime.height = Math.max(1, height)
  const aspect = runtime.width / runtime.height
  runtime.worldHeight = WORLD_HEIGHT
  runtime.worldWidth = WORLD_HEIGHT * aspect
  runtime.camera.left = -runtime.worldWidth / 2
  runtime.camera.right = runtime.worldWidth / 2
  runtime.camera.top = runtime.worldHeight / 2
  runtime.camera.bottom = -runtime.worldHeight / 2
  runtime.camera.updateProjectionMatrix()
}

const pointFromPercent = (runtime: Runtime, x: number, y: number, z = 1) =>
  new THREE.Vector3(
    (x / 100 - 0.5) * runtime.worldWidth,
    (0.5 - y / 100) * runtime.worldHeight,
    z,
  )

const rebuildAmbient = (runtime: Runtime, reducedMotion: boolean) => {
  runtime.ambientPoints.geometry.dispose()
  runtime.ambientPoints.material.dispose()
  const narrowViewport = runtime.width < 720
  const count = reducedMotion ? 32 : narrowViewport ? 70 : 130
  const positions = new Float32Array(count * 3)
  const colors = new Float32Array(count * 3)
  const palette = [new THREE.Color('#80ffe0'), new THREE.Color('#9bc9ff'), new THREE.Color('#ffe1a3')]
  for (let i = 0; i < count; i += 1) {
    const index = i * 3
    positions[index] = (Math.random() - 0.5) * runtime.worldWidth
    positions[index + 1] = (Math.random() - 0.5) * runtime.worldHeight
    positions[index + 2] = Math.random() * 2.4 - 0.2
    const color = palette[i % palette.length]
    colors[index] = color.r
    colors[index + 1] = color.g
    colors[index + 2] = color.b
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  const material = new THREE.PointsMaterial({
    size: narrowViewport ? 0.09 : 0.075,
    map: runtime.glowTexture,
    vertexColors: true,
    transparent: true,
    opacity: reducedMotion ? 0.22 : 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  })
  runtime.ambientPoints.geometry = geometry
  runtime.ambientPoints.material = material
}

const rebuildTiles = (runtime: Runtime, props: LatestProps) => {
  disposeGroup(runtime.tileGroup)
  runtime.pulseObjects = []
  const tileWidth = runtime.worldWidth / Math.max(1, props.columns)
  const tileHeight = runtime.worldHeight / Math.max(1, props.rows)

  for (const tile of props.tiles) {
    if (tile.fogged) continue
    const hasSite = tile.elements.length > 0 || tile.rubble
    if (!hasSite && tile.occupied <= 0) continue
    const x = -runtime.worldWidth / 2 + (tile.column + 0.5) * tileWidth
    const y = runtime.worldHeight / 2 - (tile.row + 0.5) * tileHeight
    const primary = tile.rubble ? new THREE.Color('#a08c79') : elementColor(tile.elements[0])
    const intensity = hasSite ? 1 : 0.58

    const haloMaterial = new THREE.SpriteMaterial({
      map: runtime.glowTexture,
      color: primary,
      transparent: true,
      opacity: 0.12 * intensity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const halo = new THREE.Sprite(haloMaterial) as PulseObject
    halo.position.set(x, y, 0.18)
    halo.scale.set(tileWidth * 1.25, tileHeight * 1.25, 1)
    halo.userData.phase = Math.random() * Math.PI * 2
    halo.userData.baseOpacity = haloMaterial.opacity
    halo.userData.baseScaleX = halo.scale.x
    halo.userData.baseScaleY = halo.scale.y
    runtime.tileGroup.add(halo)
    runtime.pulseObjects.push(halo)

    if (hasSite) {
      const elementCount = Math.max(1, tile.elements.length)
      tile.elements.slice(0, 4).forEach((element, index) => {
        const ringMaterial = new THREE.MeshBasicMaterial({
          color: elementColor(element),
          transparent: true,
          opacity: 0.2,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.7, 0.83, 48), ringMaterial) as PulseObject
        ring.position.set(x, y, 0.24 + index * 0.015)
        const ringScale = 0.56 + index * 0.12
        ring.scale.set(tileWidth * ringScale, tileHeight * ringScale, 1)
        ring.rotation.z = (index / elementCount) * Math.PI + Math.PI * 0.25
        ring.userData.phase = index * 1.7 + Math.random() * Math.PI
        ring.userData.baseOpacity = ringMaterial.opacity
        ring.userData.baseScaleX = ring.scale.x
        ring.userData.baseScaleY = ring.scale.y
        runtime.tileGroup.add(ring)
        runtime.pulseObjects.push(ring)
      })
    }

    if (tile.controller != null) {
      const ownerColor = new THREE.Color(tile.controller === 1 ? '#67d8ff' : '#ff796f')
      const ownerMaterial = new THREE.MeshBasicMaterial({
        color: ownerColor,
        transparent: true,
        opacity: 0.18,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
      const ownerRing = new THREE.Mesh(new THREE.RingGeometry(0.82, 0.9, 48), ownerMaterial) as PulseObject
      ownerRing.position.set(x, y, 0.28)
      ownerRing.scale.set(tileWidth * 0.47, tileHeight * 0.47, 1)
      ownerRing.userData.phase = Math.random() * Math.PI * 2
      ownerRing.userData.baseOpacity = ownerMaterial.opacity
      ownerRing.userData.baseScaleX = ownerRing.scale.x
      ownerRing.userData.baseScaleY = ownerRing.scale.y
      runtime.tileGroup.add(ownerRing)
      runtime.pulseObjects.push(ownerRing)
    }
  }
}

const battlefieldSignature = (props: LatestProps) => [
  props.columns,
  props.rows,
  props.region,
  props.activePlayer,
  props.reducedMotion ? 1 : 0,
  ...props.tiles.map((tile) => [
    tile.column,
    tile.row,
    tile.elements.join('.'),
    tile.controller ?? '-',
    tile.occupied,
    tile.rubble ? 1 : 0,
    tile.fogged ? 1 : 0,
  ].join(':')),
].join('|')

const updateBoardGeometry = (runtime: Runtime, props: LatestProps, force = false) => {
  const signature = battlefieldSignature(props)
  if (!force && runtime.visualSignature === signature) return
  runtime.visualSignature = signature
  runtime.boardGroup.scale.set(runtime.worldWidth, runtime.worldHeight, 1)
  const palette = regionPalette(props.region, props.activePlayer)
  runtime.backgroundMaterial.uniforms.uDeep.value.copy(palette.deep)
  runtime.backgroundMaterial.uniforms.uMid.value.copy(palette.mid)
  runtime.backgroundMaterial.uniforms.uGlow.value.copy(palette.glow)
  rebuildTiles(runtime, props)
  rebuildAmbient(runtime, !!props.reducedMotion)
}

const burstColor = (burst: ImpactBurst) => {
  if (burst.kind === 'site_play' && burst.siteElements?.length) return elementColor(burst.siteElements[0])
  if (burst.kind === 'undead_summon') return new THREE.Color('#6bff95')
  if (burst.kind === 'unit_destroyed') return new THREE.Color('#ff563f')
  if (burst.kind === 'projectile') {
    if (burst.projectileStyle === 'fire') return new THREE.Color('#ff7a2f')
    if (burst.projectileStyle === 'lightning') return new THREE.Color('#7cdcff')
    if (burst.projectileStyle === 'hook') return new THREE.Color('#d9e2e8')
    return new THREE.Color('#ffd080')
  }
  return new THREE.Color('#89d9ff')
}

const spawnBurst = (runtime: Runtime, burst: ImpactBurst, reducedMotion: boolean) => {
  const color = burstColor(burst)
  const group = new THREE.Group()
  const center = pointFromPercent(runtime, burst.x, burst.y, 1.25)
  group.position.copy(center)
  runtime.scene.add(group)

  const tileWidth = runtime.worldWidth * ((burst.tileWidthPct ?? 8) / 100)
  const tileHeight = runtime.worldHeight * ((burst.tileHeightPct ?? 8) / 100)
  const baseRadius = Math.max(0.16, Math.min(tileWidth, tileHeight) * 0.24)
  const rings: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>[] = []
  for (let index = 0; index < 2; index += 1) {
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: index === 0 ? 0.86 : 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.72, 0.92, 64), material)
    ring.scale.setScalar(baseRadius * (index === 0 ? 0.4 : 0.66))
    ring.position.z = index * 0.02
    rings.push(ring)
    group.add(ring)
  }

  const coreMaterial = new THREE.SpriteMaterial({
    map: runtime.glowTexture,
    color,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  })
  const core = new THREE.Sprite(coreMaterial)
  const coreSize = Math.max(0.45, baseRadius * 4.4)
  core.scale.set(coreSize, coreSize, 1)
  group.add(core)

  let particles: ActiveBurst['particles']
  let velocities: Float32Array | undefined
  if (burst.kind !== 'projectile') {
    const count = reducedMotion ? 8 : burst.kind === 'site_play' ? 28 : 20
    const positions = new Float32Array(count * 3)
    const colors = new Float32Array(count * 3)
    velocities = new Float32Array(count * 3)
    for (let index = 0; index < count; index += 1) {
      const offset = index * 3
      const angle = (index / count) * Math.PI * 2 + Math.random() * 0.5
      const speed = 0.52 + Math.random() * 1.45
      const particleColor = burst.siteElements?.length
        ? elementColor(burst.siteElements[index % burst.siteElements.length])
        : color
      colors[offset] = particleColor.r
      colors[offset + 1] = particleColor.g
      colors[offset + 2] = particleColor.b
      velocities[offset] = Math.cos(angle) * speed
      velocities[offset + 1] = Math.sin(angle) * speed + (burst.kind === 'undead_summon' ? 0.75 : 0.1)
      velocities[offset + 2] = Math.random() * 0.4
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    const material = new THREE.PointsMaterial({
      size: reducedMotion ? 0.13 : 0.17,
      map: runtime.glowTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    })
    particles = new THREE.Points(geometry, material)
    group.add(particles)
  }

  let beam: ActiveBurst['beam']
  let beamGlow: ActiveBurst['beamGlow']
  let beamCurve: ActiveBurst['beamCurve']
  let beamHead: ActiveBurst['beamHead']
  if (burst.kind === 'projectile') {
    const origin = pointFromPercent(
      runtime,
      burst.projectileFromX ?? burst.x,
      burst.projectileFromY ?? burst.y,
      1.36,
    )
    const destination = pointFromPercent(
      runtime,
      burst.projectileToX ?? burst.x,
      burst.projectileToY ?? burst.y,
      1.36,
    )
    const distance = origin.distanceTo(destination)
    const midpoint = origin.clone().lerp(destination, 0.5)
    const direction = destination.clone().sub(origin).normalize()
    const perpendicular = new THREE.Vector3(-direction.y, direction.x, 0)
    const arcPolarity = burst.projectileStyle === 'lightning' ? -1 : 1
    midpoint.add(perpendicular.multiplyScalar(Math.min(1.4, distance * 0.18) * arcPolarity))
    midpoint.z += Math.min(1.2, distance * 0.12)
    beamCurve = new THREE.QuadraticBezierCurve3(origin, midpoint, destination)
    const points = beamCurve.getPoints(64)
    const geometry = new THREE.BufferGeometry().setFromPoints(points)
    geometry.setDrawRange(0, 1)
    beam = new THREE.Line(
      geometry,
      new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    )
    const glowGeometry = geometry.clone()
    glowGeometry.setDrawRange(0, 1)
    beamGlow = new THREE.Line(
      glowGeometry,
      new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity: 0.32,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    )
    beamGlow.scale.set(1.003, 1.003, 1)
    runtime.scene.add(beamGlow, beam)
    const headMaterial = new THREE.SpriteMaterial({
      map: runtime.glowTexture,
      color,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    beamHead = new THREE.Sprite(headMaterial)
    beamHead.scale.set(0.62, 0.62, 1)
    beamHead.position.copy(origin)
    runtime.scene.add(beamHead)
  }

  const duration = Math.max(
    260,
    burst.fxDurationMs ?? (burst.kind === 'site_play' ? 1900 : burst.kind === 'projectile' ? 720 : 760),
  )
  runtime.bursts.set(burst.id, {
    id: burst.id,
    startedAt: performance.now(),
    duration,
    group,
    rings,
    ringBaseSize: baseRadius,
    core,
    coreBaseSize: coreSize,
    particles,
    velocities,
    beam,
    beamGlow,
    beamCurve,
    beamHead,
  })
  runtime.impactEnergy = Math.min(1, runtime.impactEnergy + (burst.kind === 'unit_destroyed' ? 0.62 : 0.34))
}

const removeBurst = (runtime: Runtime, burst: ActiveBurst) => {
  runtime.scene.remove(burst.group)
  disposeGroup(burst.group)
  for (const object of [burst.beam, burst.beamGlow, burst.beamHead]) {
    if (!object) continue
    runtime.scene.remove(object)
    const disposable = object as unknown as {
      geometry?: { dispose: () => void }
      material?: THREE.Material | THREE.Material[]
    }
    disposable.geometry?.dispose()
    if (disposable.material) disposeMaterial(disposable.material)
  }
  runtime.bursts.delete(burst.id)
}

const updateBursts = (runtime: Runtime, now: number, deltaSeconds: number) => {
  for (const burst of Array.from(runtime.bursts.values())) {
    const progress = Math.min(1, Math.max(0, (now - burst.startedAt) / burst.duration))
    const eased = 1 - Math.pow(1 - progress, 3)
    const fade = 1 - Math.pow(progress, 1.45)
    burst.rings.forEach((ring, index) => {
      const spread = index === 0 ? 2.8 : 4.2
      ring.scale.setScalar(burst.ringBaseSize * (0.16 + eased * spread))
      ring.rotation.z += deltaSeconds * (index === 0 ? 0.72 : -0.45)
      ring.material.opacity = fade * (index === 0 ? 0.78 : 0.4)
    })
    burst.core.material.opacity = Math.max(0, fade * (1 - progress * 0.45))
    const coreScale = 0.62 + Math.sin(progress * Math.PI) * 1.45
    burst.core.material.rotation = progress * 0.8
    burst.core.scale.setScalar(burst.coreBaseSize * coreScale)

    if (burst.particles && burst.velocities) {
      const attribute = burst.particles.geometry.getAttribute('position') as THREE.BufferAttribute
      const positions = attribute.array as Float32Array
      for (let index = 0; index < positions.length; index += 3) {
        positions[index] += burst.velocities[index] * deltaSeconds
        positions[index + 1] += burst.velocities[index + 1] * deltaSeconds
        positions[index + 2] += burst.velocities[index + 2] * deltaSeconds
        burst.velocities[index] *= Math.pow(0.34, deltaSeconds)
        burst.velocities[index + 1] = burst.velocities[index + 1] * Math.pow(0.4, deltaSeconds) - deltaSeconds * 0.42
      }
      attribute.needsUpdate = true
      burst.particles.material.opacity = Math.max(0, fade)
    }

    if (burst.beam && burst.beamGlow && burst.beamCurve && burst.beamHead) {
      const travel = Math.min(1, progress / 0.68)
      const pointCount = (burst.beam.geometry.getAttribute('position')?.count ?? 65)
      const drawn = Math.max(2, Math.floor(pointCount * travel))
      burst.beam.geometry.setDrawRange(0, drawn)
      burst.beamGlow.geometry.setDrawRange(0, drawn)
      burst.beam.material.opacity = progress > 0.7 ? (1 - progress) / 0.3 : 0.96
      burst.beamGlow.material.opacity = burst.beam.material.opacity * 0.4
      burst.beamHead.position.copy(burst.beamCurve.getPoint(travel))
      burst.beamHead.material.opacity = burst.beam.material.opacity
      const headScale = 0.45 + Math.sin(now * 0.02) * 0.08
      burst.beamHead.scale.set(headScale, headScale, 1)
    }

    if (progress >= 1) removeBurst(runtime, burst)
  }
}

const createRuntime = (host: HTMLDivElement, latest: React.MutableRefObject<LatestProps>): Runtime => {
  const renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: true,
    powerPreference: 'high-performance',
    premultipliedAlpha: false,
  })
  renderer.setClearColor(0x000000, 0)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.1
  renderer.domElement.setAttribute('aria-hidden', 'true')
  renderer.domElement.className = 'so-three-battlefield-canvas'
  host.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  const camera = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 30)
  camera.position.set(0, 0, 10)
  camera.lookAt(0, 0, 0)

  const palette = regionPalette(latest.current.region, latest.current.activePlayer)
  const backgroundMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uImpact: { value: 0 },
      uDeep: { value: palette.deep },
      uMid: { value: palette.mid },
      uGlow: { value: palette.glow },
    },
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    depthWrite: false,
    depthTest: false,
  })
  const boardGroup = new THREE.Group()
  const boardPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), backgroundMaterial)
  boardPlane.position.z = -0.5
  boardGroup.add(boardPlane)
  scene.add(boardGroup)

  const tileGroup = new THREE.Group()
  const ambientGroup = new THREE.Group()
  scene.add(tileGroup, ambientGroup)
  const glowTexture = makeGlowTexture()
  const ambientPoints = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial())
  ambientGroup.add(ambientPoints)

  const renderPass = new RenderPass(scene, camera)
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.72, 0.68, 0.16)
  const outputPass = new OutputPass()
  const composer = new EffectComposer(renderer)
  composer.addPass(renderPass)
  composer.addPass(bloom)
  composer.addPass(outputPass)

  const runtime: Runtime = {
    host,
    renderer,
    scene,
    camera,
    composer,
    bloom,
    backgroundMaterial,
    boardGroup,
    tileGroup,
    ambientGroup,
    ambientPoints,
    glowTexture,
    pulseObjects: [],
    bursts: new Map(),
    seenBurstIds: new Set(),
    raf: null,
    observer: null,
    worldWidth: WORLD_HEIGHT,
    worldHeight: WORLD_HEIGHT,
    width: 1,
    height: 1,
    disposed: false,
    lastFrameAt: performance.now(),
    impactEnergy: 0,
    visualSignature: '',
  }

  const resize = () => {
    const rect = host.getBoundingClientRect()
    const width = Math.max(1, Math.floor(rect.width))
    const height = Math.max(1, Math.floor(rect.height))
    const dprCap = latest.current.reducedMotion ? 1.15 : width < 720 ? 1.4 : 1.75
    renderer.setPixelRatio(Math.min(dprCap, Math.max(1, window.devicePixelRatio || 1)))
    renderer.setSize(width, height, false)
    composer.setSize(width, height)
    bloom.setSize(width, height)
    setCameraBounds(runtime, width, height)
    updateBoardGeometry(runtime, latest.current, true)
  }
  resize()
  if (SafeResizeObserver) {
    runtime.observer = new SafeResizeObserver(resize)
    runtime.observer.observe(host)
  } else {
    window.addEventListener('resize', resize)
    ;(runtime as Runtime & { legacyResize?: () => void }).legacyResize = resize
  }

  const animate = (now: number) => {
    if (runtime.disposed) return
    runtime.raf = window.requestAnimationFrame(animate)
    if (document.hidden) return
    const deltaSeconds = Math.min(0.05, Math.max(0, (now - runtime.lastFrameAt) / 1000))
    runtime.lastFrameAt = now
    const reducedMotion = !!latest.current.reducedMotion
    const time = now / 1000
    runtime.backgroundMaterial.uniforms.uTime.value = reducedMotion ? time * 0.22 : time
    runtime.impactEnergy = Math.max(0, runtime.impactEnergy - deltaSeconds * 1.35)
    if (latest.current.isImpact) runtime.impactEnergy = Math.max(runtime.impactEnergy, 0.32)
    runtime.backgroundMaterial.uniforms.uImpact.value = runtime.impactEnergy

    if (!reducedMotion) {
      runtime.ambientGroup.rotation.z = Math.sin(time * 0.08) * 0.018
      runtime.ambientGroup.position.y = Math.sin(time * 0.22) * 0.06
      for (const object of runtime.pulseObjects) {
        const phase = object.userData.phase ?? 0
        const pulse = Math.sin(time * 1.35 + phase)
        const material = (object as THREE.Mesh).material as THREE.Material & { opacity?: number }
        if (typeof material?.opacity === 'number') {
          material.opacity = (object.userData.baseOpacity ?? material.opacity) * (0.82 + pulse * 0.18)
        }
        const sx = object.userData.baseScaleX
        const sy = object.userData.baseScaleY
        if (sx != null && sy != null) {
          const scalePulse = 1 + pulse * 0.035
          object.scale.set(sx * scalePulse, sy * scalePulse, 1)
        }
      }
    }
    updateBursts(runtime, now, deltaSeconds)
    composer.render()
  }
  runtime.raf = window.requestAnimationFrame(animate)
  return runtime
}

const destroyRuntime = (runtime: Runtime) => {
  runtime.disposed = true
  if (runtime.raf != null) window.cancelAnimationFrame(runtime.raf)
  runtime.observer?.disconnect()
  const legacyResize = (runtime as Runtime & { legacyResize?: () => void }).legacyResize
  if (legacyResize) window.removeEventListener('resize', legacyResize)
  for (const burst of Array.from(runtime.bursts.values())) removeBurst(runtime, burst)
  runtime.scene.traverse((object) => {
    const mesh = object as THREE.Mesh
    mesh.geometry?.dispose?.()
    if (mesh.material) disposeMaterial(mesh.material)
  })
  runtime.glowTexture.dispose()
  runtime.composer.dispose()
  runtime.renderer.dispose()
  runtime.renderer.forceContextLoss()
  runtime.renderer.domElement.remove()
}

export function ThreeBattlefield({
  columns,
  rows,
  tiles,
  bursts,
  region,
  activePlayer,
  reducedMotion = false,
  isImpact = false,
  className,
}: ThreeBattlefieldProps) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const runtimeRef = useRef<Runtime | null>(null)
  const latestRef = useRef<LatestProps>({
    columns,
    rows,
    tiles,
    bursts,
    region,
    activePlayer,
    reducedMotion,
    isImpact,
  })
  latestRef.current = { columns, rows, tiles, bursts, region, activePlayer, reducedMotion, isImpact }

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    try {
      runtimeRef.current = createRuntime(host, latestRef)
      host.dataset.threeReady = 'true'
    } catch (error) {
      host.dataset.threeReady = 'false'
      console.warn('Three.js battlefield unavailable; using the canvas presentation fallback.', error)
    }
    return () => {
      if (runtimeRef.current) destroyRuntime(runtimeRef.current)
      runtimeRef.current = null
    }
  }, [])

  useEffect(() => {
    const runtime = runtimeRef.current
    if (!runtime) return
    updateBoardGeometry(runtime, latestRef.current)
  }, [activePlayer, columns, reducedMotion, region, rows, tiles])

  useEffect(() => {
    const runtime = runtimeRef.current
    if (!runtime) return
    for (const burst of bursts) {
      if (runtime.seenBurstIds.has(burst.id)) continue
      runtime.seenBurstIds.add(burst.id)
      spawnBurst(runtime, burst, reducedMotion)
    }
    if (runtime.seenBurstIds.size > 900) {
      const activeIds = new Set(bursts.map((burst) => burst.id))
      runtime.seenBurstIds = new Set(Array.from(runtime.seenBurstIds).filter((id) => activeIds.has(id)))
    }
  }, [bursts, reducedMotion])

  return (
    <div
      ref={hostRef}
      className={['so-three-battlefield', className].filter(Boolean).join(' ')}
      aria-hidden="true"
    />
  )
}
