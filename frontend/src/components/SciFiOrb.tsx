import { useEffect, useRef } from 'react';

interface SciFiOrbProps {
  isThinking?: boolean;
  isSpeaking?: boolean;
  size?: 'hero' | 'panel' | 'avatar';
  className?: string;
}

/** Dense golden holographic particle sphere — Iron Man style. */
export function SciFiOrb({
  isThinking = false,
  isSpeaking = false,
  size = 'panel',
  className,
}: SciFiOrbProps) {
  const active = isThinking || isSpeaking;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activeRef = useRef(active);
  activeRef.current = active;

  const px = size === 'hero' ? 380 : size === 'avatar' ? 100 : 220;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = px;
    const h = px;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = w / 2;
    const cy = h / 2;
    const radius = w * 0.36;

    type Particle = {
      theta: number;
      phi: number;
      r: number;
      speed: number;
      size: number;
      brightness: number;
      trail: number;
    };

    const N = size === 'hero' ? 1400 : 700;
    const particles: Particle[] = [];
    for (let i = 0; i < N; i++) {
      // Fibonacci-ish sphere distribution with some thickness
      const y = 1 - (i / (N - 1)) * 2;
      const rind = Math.sqrt(1 - y * y);
      const theta = i * 2.399963229728653; // golden angle
      const shell = 0.72 + Math.random() * 0.28;
      particles.push({
        theta,
        phi: Math.acos(y),
        r: radius * shell,
        speed: 0.003 + Math.random() * 0.01,
        size: 0.6 + Math.random() * 1.8,
        brightness: 0.35 + Math.random() * 0.65,
        trail: Math.random(),
      });
      // store x bias via theta offset for variety
      particles[i].theta = theta + Math.random() * 0.4;
      void rind;
    }

    // Inner swirling core particles
    const coreN = size === 'hero' ? 220 : 100;
    const core: Particle[] = [];
    for (let i = 0; i < coreN; i++) {
      core.push({
        theta: Math.random() * Math.PI * 2,
        phi: Math.random() * Math.PI,
        r: radius * (0.08 + Math.random() * 0.28),
        speed: 0.02 + Math.random() * 0.04,
        size: 0.8 + Math.random() * 2.2,
        brightness: 0.7 + Math.random() * 0.3,
        trail: Math.random(),
      });
    }

    let rotY = 0;
    let rotX = 0.35;
    let pulse = 0;
    let frame = 0;
    let raf = 0;

    const project = (x: number, y: number, z: number) => {
      // rotate around Y then X
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);

      let x1 = x * cosY - z * sinY;
      let z1 = x * sinY + z * cosY;
      let y1 = y * cosX - z1 * sinX;
      z1 = y * sinX + z1 * cosX;

      const scale = 1.15 + z1 / (radius * 3.2);
      return {
        x: cx + x1 * scale,
        y: cy + y1 * scale,
        z: z1,
        scale,
      };
    };

    const drawParticle = (
      p: Particle,
      intensity: number,
      baseAlpha: number,
    ) => {
      const sinPhi = Math.sin(p.phi);
      const x = p.r * sinPhi * Math.cos(p.theta);
      const y = p.r * Math.cos(p.phi);
      const z = p.r * sinPhi * Math.sin(p.theta);
      const pt = project(x, y, z);

      // depth cue
      const depth = (pt.z + radius) / (radius * 2);
      const alpha = baseAlpha * p.brightness * (0.25 + depth * 0.75) * intensity;
      if (alpha < 0.02) return;

      const s = p.size * pt.scale * (0.7 + depth * 0.6);
      const g = ctx!.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, s * 2.2);
      g.addColorStop(0, `rgba(255, 245, 200, ${Math.min(1, alpha)})`);
      g.addColorStop(0.35, `rgba(251, 191, 36, ${alpha * 0.85})`);
      g.addColorStop(1, `rgba(180, 83, 9, 0)`);
      ctx!.fillStyle = g;
      ctx!.beginPath();
      ctx!.arc(pt.x, pt.y, s * 2.2, 0, Math.PI * 2);
      ctx!.fill();
    };

    const tick = () => {
      frame += 1;
      const isOn = activeRef.current;
      const speedMul = isOn ? 2.4 : 1;
      const pulseTarget = isOn ? 1 : 0;
      pulse += (pulseTarget - pulse) * 0.06;

      rotY += 0.0045 * speedMul;
      rotX = 0.32 + Math.sin(frame * 0.008) * 0.04;

      const breath = 1 + Math.sin(frame * (isOn ? 0.12 : 0.05)) * (0.03 + pulse * 0.05);
      const intensity = 0.75 + pulse * 0.55;

      ctx!.clearRect(0, 0, w, h);

      // Outer soft glow
      const glowR = radius * 1.55 * breath;
      const glow = ctx!.createRadialGradient(cx, cy, radius * 0.2, cx, cy, glowR);
      glow.addColorStop(0, `rgba(251, 191, 36, ${0.12 + pulse * 0.18})`);
      glow.addColorStop(0.45, `rgba(180, 83, 9, ${0.06 + pulse * 0.08})`);
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx!.fillStyle = glow;
      ctx!.beginPath();
      ctx!.arc(cx, cy, glowR, 0, Math.PI * 2);
      ctx!.fill();

      // Move + draw shell particles (back to front roughly by updating then sorting batch)
      for (const p of particles) {
        p.theta += p.speed * speedMul * (0.6 + p.trail);
        p.phi += Math.sin(p.theta * 1.7 + frame * 0.01) * 0.0015 * speedMul;
      }

      // Sort by depth for nicer occlusion
      const drawn = particles.map((p) => {
        const sinPhi = Math.sin(p.phi);
        const x = p.r * sinPhi * Math.cos(p.theta) * breath;
        const y = p.r * Math.cos(p.phi) * breath;
        const z = p.r * sinPhi * Math.sin(p.theta) * breath;
        const pt = project(x, y, z);
        return { p, pt, x, y, z };
      });
      drawn.sort((a, b) => a.pt.z - b.pt.z);

      for (const { p, pt } of drawn) {
        const depth = (pt.z + radius) / (radius * 2);
        const alpha = (0.35 + pulse * 0.4) * p.brightness * (0.2 + depth * 0.8) * intensity;
        if (alpha < 0.03) continue;
        const s = p.size * pt.scale * (0.65 + depth * 0.7);
        const g = ctx!.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, s * 2.4);
        g.addColorStop(0, `rgba(255, 250, 220, ${Math.min(1, alpha)})`);
        g.addColorStop(0.4, `rgba(251, 191, 36, ${alpha * 0.8})`);
        g.addColorStop(1, 'rgba(120, 53, 15, 0)');
        ctx!.fillStyle = g;
        ctx!.beginPath();
        ctx!.arc(pt.x, pt.y, s * 2.2, 0, Math.PI * 2);
        ctx!.fill();
      }

      // Core swirl
      for (const p of core) {
        p.theta += p.speed * speedMul;
        p.phi += 0.01 * speedMul;
        drawParticle(
          { ...p, r: p.r * breath },
          intensity * 1.3,
          0.7 + pulse * 0.3,
        );
      }

      // Bright center flare
      const coreGlow = ctx!.createRadialGradient(cx, cy, 0, cx, cy, radius * 0.28 * breath);
      coreGlow.addColorStop(0, `rgba(255, 252, 235, ${0.85 + pulse * 0.15})`);
      coreGlow.addColorStop(0.35, `rgba(251, 191, 36, ${0.45 + pulse * 0.25})`);
      coreGlow.addColorStop(1, 'rgba(180, 83, 9, 0)');
      ctx!.fillStyle = coreGlow;
      ctx!.beginPath();
      ctx!.arc(cx, cy, radius * 0.28 * breath, 0, Math.PI * 2);
      ctx!.fill();

      // Thin orbital rings
      ctx!.save();
      ctx!.translate(cx, cy);
      ctx!.strokeStyle = `rgba(251, 191, 36, ${0.18 + pulse * 0.15})`;
      ctx!.lineWidth = 1;
      for (let i = 0; i < 3; i++) {
        ctx!.save();
        ctx!.rotate(rotY * (0.4 + i * 0.2) + i);
        ctx!.scale(1, 0.32 + i * 0.08);
        ctx!.beginPath();
        ctx!.arc(0, 0, radius * (0.95 + i * 0.12) * breath, 0, Math.PI * 2);
        ctx!.stroke();
        ctx!.restore();
      }
      ctx!.restore();

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [px, size]);

  return (
    <div
      className={className}
      style={{
        width: px,
        height: px,
        margin: '0 auto',
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <canvas
        ref={canvasRef}
        style={{
          width: px,
          height: px,
          borderRadius: '50%',
        }}
      />
    </div>
  );
}
