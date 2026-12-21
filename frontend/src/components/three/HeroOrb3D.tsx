import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

function FallbackOrb({ size = 148 }: { size?: number }) {
  return (
    <div
      className="relative flex items-center justify-center rounded-full"
      style={{
        width: size,
        height: size,
        background:
          'radial-gradient(circle at 34% 30%, #d1fae5 0%, #34d399 36%, #059669 68%, #064e3b 100%)',
        boxShadow:
          '0 0 60px rgba(46, 209, 138, 0.5), 0 0 120px rgba(16, 185, 129, 0.25), inset 0 0 28px rgba(255,255,255,0.5)',
      }}
      aria-hidden="true"
    >
      <div
        className="h-2/5 w-2/5 rounded-full blur-md"
        style={{
          background: 'radial-gradient(circle, rgba(255,255,255,0.85) 0%, rgba(110,231,183,0) 75%)',
        }}
      />
      <div className="absolute inset-0 flex items-center justify-center">
        <svg viewBox="0 0 24 24" className="h-8 w-8 drop-shadow-sm" fill="none">
          <path
            d="M4 12h4.2l2.1-5.2L13.7 17.2l2.1-5.2H20"
            stroke="#062118"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    </div>
  );
}

export const HeroOrb3D: React.FC<{ size?: number; className?: string }> = ({
  size = 180,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'low-power',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(size, size);
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    camera.position.z = 4.4;

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    // Outer translucent glass shell
    const outerGeo = new THREE.SphereGeometry(1.18, 48, 48);
    const outerMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#6ee7b7'),
      emissive: new THREE.Color('#059669'),
      emissiveIntensity: 0.28,
      roughness: 0.16,
      metalness: 0.05,
      transparent: true,
      opacity: 0.34,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
    });
    const outerMesh = new THREE.Mesh(outerGeo, outerMat);
    rootGroup.add(outerMesh);

    // Inner luminous core (deformed icosahedron for subtle organic plasma feel)
    const coreGeo = new THREE.IcosahedronGeometry(0.76, 4);
    const coreBasePos = coreGeo.attributes.position.array.slice() as Float32Array;
    const coreMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#34d399'),
      emissive: new THREE.Color('#10b981'),
      emissiveIntensity: 0.95,
      roughness: 0.25,
      metalness: 0.15,
      transparent: true,
      opacity: 0.92,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    rootGroup.add(coreMesh);

    // Wireframe orbital rings
    const ringGeo1 = new THREE.TorusGeometry(1.42, 0.012, 12, 96);
    const ringMat1 = new THREE.MeshBasicMaterial({
      color: '#10b981',
      transparent: true,
      opacity: 0.42,
    });
    const ring1 = new THREE.Mesh(ringGeo1, ringMat1);
    ring1.rotation.x = Math.PI * 0.42;
    ring1.rotation.y = Math.PI * 0.12;
    rootGroup.add(ring1);

    const ringGeo2 = new THREE.TorusGeometry(1.62, 0.008, 12, 96);
    const ringMat2 = new THREE.MeshBasicMaterial({
      color: '#065f46',
      transparent: true,
      opacity: 0.25,
    });
    const ring2 = new THREE.Mesh(ringGeo2, ringMat2);
    ring2.rotation.x = Math.PI * 0.65;
    ring2.rotation.y = -Math.PI * 0.28;
    rootGroup.add(ring2);

    // Subtle orbiting particles
    const particleCount = 48;
    const particlePositions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const r = 1.45 + Math.random() * 0.42;
      particlePositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      particlePositions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      particlePositions[i * 3 + 2] = r * Math.cos(phi);
    }
    const particlesGeo = new THREE.BufferGeometry();
    particlesGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
    const particlesMat = new THREE.PointsMaterial({
      color: '#2ed18a',
      size: 0.045,
      transparent: true,
      opacity: 0.72,
    });
    const particles = new THREE.Points(particlesGeo, particlesMat);
    rootGroup.add(particles);

    // Soft studio lighting
    const ambientLight = new THREE.AmbientLight('#ecfdf5', 1.1);
    scene.add(ambientLight);
    const keyLight = new THREE.PointLight('#d9f99d', 3.4, 15);
    keyLight.position.set(2.4, 2.8, 3.2);
    scene.add(keyLight);
    const rimLight = new THREE.PointLight('#34d399', 2.6, 15);
    rimLight.position.set(-2.6, -1.8, 2.0);
    scene.add(rimLight);

    // Pointer parallax
    let targetX = 0;
    let targetY = 0;
    const onPointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
      targetX = Math.max(-1, Math.min(1, nx)) * 0.28;
      targetY = Math.max(-1, Math.min(1, ny)) * 0.22;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    let visible = true;
    const observer =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              visible = entries[0]?.isIntersecting ?? true;
            },
            { threshold: 0.05 },
          )
        : null;
    observer?.observe(container);

    let rafId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      if (!visible || document.hidden) return;

      const t = clock.getElapsedTime();
      if (!reducedMotion) {
        // Gentle organic vertex ripple on inner core
        const pos = coreGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
          const bx = coreBasePos[i * 3];
          const by = coreBasePos[i * 3 + 1];
          const bz = coreBasePos[i * 3 + 2];
          const wave = 1 + 0.055 * Math.sin(t * 1.4 + bx * 3.1 + by * 2.4 + bz * 1.8);
          pos.setXYZ(i, bx * wave, by * wave, bz * wave);
        }
        pos.needsUpdate = true;
        coreGeo.computeVertexNormals();

        coreMesh.rotation.y = t * 0.22;
        ring1.rotation.z = t * 0.16;
        ring2.rotation.z = -t * 0.12;
        particles.rotation.y = t * 0.08;
        particles.rotation.x = Math.sin(t * 0.18) * 0.08;
      }

      rootGroup.rotation.y += (targetX - rootGroup.rotation.y) * 0.05;
      rootGroup.rotation.x += (targetY - rootGroup.rotation.x) * 0.05;
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      outerGeo.dispose();
      outerMat.dispose();
      coreGeo.dispose();
      coreMat.dispose();
      ringGeo1.dispose();
      ringMat1.dispose();
      ringGeo2.dispose();
      ringMat2.dispose();
      particlesGeo.dispose();
      particlesMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [size]);

  return (
    <div
      className={`relative flex items-center justify-center ${className}`}
      style={{ width: size, height: size }}
    >
      {/* Ambient emerald glow halo behind orb */}
      <div
        className="pointer-events-none absolute inset-3 rounded-full blur-2xl"
        style={{
          background:
            'radial-gradient(circle, rgba(46,209,138,0.58) 0%, rgba(16,185,129,0.20) 58%, transparent 78%)',
        }}
        aria-hidden="true"
      />
      {webglFailed ? (
        <FallbackOrb size={Math.round(size * 0.78)} />
      ) : (
        <div
          ref={containerRef}
          className="relative z-10"
          style={{ width: size, height: size }}
          aria-hidden="true"
        />
      )}
      {/* Crisp center trace emblem overlay */}
      <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#072318]/80 shadow-sm ring-1 ring-emerald-200/35 backdrop-blur-sm">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
            <path
              d="M4 12h4.2l2.1-5.2L13.7 17.2l2.1-5.2H20"
              stroke="#6ee7b7"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </div>
    </div>
  );
};

export default HeroOrb3D;
