"use client";

import { useEffect, useRef } from "react";

import { COLOUR_LABEL, colourFor } from "@/lib/analytics";
import { cn } from "@/lib/cn";
import type { DayColour } from "@/lib/types";

type Rgb = readonly [number, number, number];

/** Particle colour per WHOOP recovery zone, as RGB. Matches the theme tokens in `app/globals.css`. */
export const ORB_COLOR: Record<DayColour, Rgb> = {
  green: [61, 220, 151],
  yellow: [245, 200, 75],
  red: [255, 122, 122],
  unknown: [122, 134, 150],
};

/** Green from 67%, yellow from 34% to 66%, red below 34%, grey without a score. */
export function orbColorFor(recovery: number | null): Rgb {
  return ORB_COLOR[colourFor(recovery)];
}

const PARTICLE_COUNT = 1500;
/** Camera distance in sphere radii. Smaller means stronger perspective. */
const CAMERA = 3.4;
const TILT = 0.38;
const SPIN_PER_SECOND = 0.21;
/** Sphere radius as a share of half the canvas, leaving room for the glow and the pulse. */
const RADIUS_SHARE = 0.84;

type Sphere = { x: Float32Array; y: Float32Array; z: Float32Array; size: Float32Array };

let sphereCache: Sphere | null = null;

/** Evenly spread points on a unit sphere (Fibonacci lattice) with a fixed pseudo-random size each. */
function sphere(): Sphere {
  if (sphereCache) {
    return sphereCache;
  }
  const x = new Float32Array(PARTICLE_COUNT);
  const y = new Float32Array(PARTICLE_COUNT);
  const z = new Float32Array(PARTICLE_COUNT);
  const size = new Float32Array(PARTICLE_COUNT);
  const golden = Math.PI * (3 - Math.sqrt(5));
  let seed = 20261228;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let index = 0; index < PARTICLE_COUNT; index += 1) {
    const height = 1 - (2 * (index + 0.5)) / PARTICLE_COUNT;
    const ring = Math.sqrt(1 - height * height);
    const angle = golden * index;
    // A little radial scatter gives the shell some thickness.
    const shell = 1 + (random() - 0.5) * 0.07;
    x[index] = Math.cos(angle) * ring * shell;
    y[index] = height * shell;
    z[index] = Math.sin(angle) * ring * shell;
    size[index] = 0.55 + random() * 0.9;
  }
  sphereCache = { x, y, z, size };
  return sphereCache;
}

function smoothstep(low: number, high: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
}

/**
 * A rotating sphere of 1,500 particles drawn on a canvas, with the composite
 * readiness score in its centre. The particle colour follows today's WHOOP
 * recovery zone.
 */
export function ReadinessOrb({
  recovery,
  readiness,
  caption = "Readiness",
  detail,
  className,
}: {
  /** WHOOP recovery, 0 to 100. Drives the colour. */
  recovery: number | null;
  /** Composite readiness, 0 to 100. Shown in the centre. */
  readiness: number | null;
  caption?: string;
  /** Small line under the orb, e.g. the recovery percentage. */
  detail?: React.ReactNode;
  className?: string;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const targetRef = useRef<Rgb>(orbColorFor(recovery));
  const repaintRef = useRef<(() => void) | null>(null);

  // A new recovery score retargets the colour; the running loop eases towards it.
  useEffect(() => {
    targetRef.current = orbColorFor(recovery);
    repaintRef.current?.();
  }, [recovery]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!wrap || !canvas || !context) {
      return;
    }

    const points = sphere();
    const order = new Uint16Array(PARTICLE_COUNT);
    for (let index = 0; index < PARTICLE_COUNT; index += 1) {
      order[index] = index;
    }
    const depth = new Float32Array(PARTICLE_COUNT);
    const screenX = new Float32Array(PARTICLE_COUNT);
    const screenY = new Float32Array(PARTICLE_COUNT);
    const scaleAt = new Float32Array(PARTICLE_COUNT);

    const colour: [number, number, number] = [...targetRef.current];
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let cssSize = 0;
    let ratio = 1;
    let frame = 0;
    let visible = true;
    let lastTime = 0;
    let clock = 0;

    const draw = (t: number) => {
      if (cssSize === 0) {
        return;
      }
      const centre = cssSize / 2;
      const pulse = 1 + Math.sin(t * 0.9) * 0.026;
      const radius = centre * RADIUS_SHARE * pulse;
      const spin = t * SPIN_PER_SECOND;
      const tilt = TILT + Math.sin(t * 0.31) * 0.06;
      const cosSpin = Math.cos(spin);
      const sinSpin = Math.sin(spin);
      const cosTilt = Math.cos(tilt);
      const sinTilt = Math.sin(tilt);

      for (let index = 0; index < PARTICLE_COUNT; index += 1) {
        const px = points.x[index];
        const py = points.y[index];
        const pz = points.z[index];
        // Spin about the vertical axis, then tilt towards the viewer.
        const rx = px * cosSpin + pz * sinSpin;
        const rz = -px * sinSpin + pz * cosSpin;
        const ry = py * cosTilt - rz * sinTilt;
        const z = py * sinTilt + rz * cosTilt;
        const perspective = CAMERA / (CAMERA - z);
        depth[index] = z;
        scaleAt[index] = perspective;
        screenX[index] = centre + rx * radius * perspective;
        screenY[index] = centre + ry * radius * perspective;
      }
      // Far particles first, so near ones are painted over them.
      order.sort((left, right) => depth[left] - depth[right]);

      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, cssSize, cssSize);

      const [red, green, blue] = colour;
      const rgb = `${Math.round(red)}, ${Math.round(green)}, ${Math.round(blue)}`;

      const glow = context.createRadialGradient(centre, centre, 0, centre, centre, centre);
      glow.addColorStop(0, `rgba(${rgb}, 0.2)`);
      glow.addColorStop(0.55, `rgba(${rgb}, 0.07)`);
      glow.addColorStop(1, `rgba(${rgb}, 0)`);
      context.globalAlpha = 1;
      context.fillStyle = glow;
      context.fillRect(0, 0, cssSize, cssSize);

      context.fillStyle = `rgb(${rgb})`;
      const unit = Math.max(0.7, cssSize / 260);
      for (let rank = 0; rank < PARTICLE_COUNT; rank += 1) {
        const index = order[rank];
        const near = (depth[index] + 1) / 2;
        const dx = screenX[index] - centre;
        const dy = screenY[index] - centre;
        const fromCentre = Math.sqrt(dx * dx + dy * dy) / radius;
        // Perspective fade: far particles are dimmer. The centre stays calm so the score reads clearly.
        const calm = 0.22 + 0.78 * smoothstep(0.3, 0.72, fromCentre);
        const alpha = (0.1 + 0.9 * near ** 1.7) * calm;
        if (alpha < 0.02) {
          continue;
        }
        const size = points.size[index] * unit * scaleAt[index] * (0.55 + 0.75 * near);
        context.globalAlpha = alpha;
        context.beginPath();
        context.arc(screenX[index], screenY[index], size, 0, Math.PI * 2);
        context.fill();
      }
      context.globalAlpha = 1;
    };

    const settle = () => {
      const target = targetRef.current;
      colour[0] = target[0];
      colour[1] = target[1];
      colour[2] = target[2];
    };

    const loop = (now: number) => {
      const elapsed = lastTime === 0 ? 0 : Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      clock += elapsed;
      const target = targetRef.current;
      const ease = 1 - Math.exp(-elapsed * 4);
      for (let channel = 0; channel < 3; channel += 1) {
        colour[channel] += (target[channel] - colour[channel]) * ease;
      }
      draw(clock);
      frame = window.requestAnimationFrame(loop);
    };

    const stop = () => {
      if (frame !== 0) {
        window.cancelAnimationFrame(frame);
        frame = 0;
      }
      lastTime = 0;
    };

    const start = () => {
      stop();
      if (reducedMotion.matches) {
        settle();
        draw(clock);
        return;
      }
      if (visible && !document.hidden) {
        frame = window.requestAnimationFrame(loop);
      }
    };

    const resize = () => {
      const next = Math.round(wrap.clientWidth);
      if (next === 0) {
        return;
      }
      cssSize = next;
      ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(cssSize * ratio);
      canvas.height = Math.round(cssSize * ratio);
      // Paint at once so the orb never shows blank between a resize and the next frame.
      draw(clock);
    };

    repaintRef.current = () => {
      if (frame === 0) {
        settle();
        draw(clock);
      }
    };

    resize();
    start();

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(wrap);
    const intersectionObserver = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      start();
    });
    intersectionObserver.observe(wrap);
    document.addEventListener("visibilitychange", start);
    reducedMotion.addEventListener("change", start);

    return () => {
      stop();
      repaintRef.current = null;
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      document.removeEventListener("visibilitychange", start);
      reducedMotion.removeEventListener("change", start);
    };
  }, []);

  const zone = colourFor(recovery);
  const label =
    readiness === null
      ? "No readiness score."
      : `Readiness ${Math.round(readiness)} out of 100.${
          recovery === null ? "" : ` WHOOP recovery ${Math.round(recovery)} percent, ${COLOUR_LABEL[zone]}.`
        }`;

  return (
    <div className={cn("mx-auto w-full max-w-[280px]", className)}>
      <div ref={wrapRef} role="img" aria-label={label} className="relative aspect-square w-full [container-type:inline-size]">
        <canvas ref={canvasRef} aria-hidden className="absolute inset-0 size-full" />
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center" aria-hidden>
          <span
            className="num font-medium leading-none tracking-tight text-ink [text-shadow:0_2px_18px_rgb(11_13_16/0.9)]"
            style={{ fontSize: "clamp(2.25rem, 27cqw, 4.75rem)" }}
          >
            {readiness === null ? "—" : Math.round(readiness)}
          </span>
          <span className="mt-[3cqw] font-medium text-ink" style={{ fontSize: "clamp(0.75rem, 5.2cqw, 0.9375rem)" }}>
            {caption}
          </span>
        </div>
      </div>
      {/* Under the orb, not inside it: small text over moving particles is hard to read. */}
      {detail ? (
        <p aria-hidden className="-mt-1 text-center text-sm text-muted">
          {detail}
        </p>
      ) : null}
    </div>
  );
}
