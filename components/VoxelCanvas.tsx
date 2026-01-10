import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { isTwoFingers, isFist, isPinching, isPointing, isOpenPalm } from '../utils/gestureUtils';
import { playBuildSound, playToolSwitchSound } from '../utils/audioUtils';
import { PlanetConfig } from '../types';

interface VoxelCanvasProps {
  onReady: () => void;
}

// Minimal type definition for MediaPipe Results
interface Results {
    multiHandLandmarks: any[][];
    multiHandedness: any[];
    image: HTMLCanvasElement | OffscreenCanvas | ImageBitmap;
}

const PLANETS: PlanetConfig[] = [
    { name: 'Mercury', color: 0x999999, size: 0.4, distance: 4, speed: 4.1, temp: '167°C', composition: 'Terrestrial' },
    { name: 'Venus', color: 0xe3bb76, size: 0.9, distance: 6, speed: 1.6, temp: '464°C', composition: 'Terrestrial' },
    { name: 'Earth', color: 0x2233ff, size: 1, distance: 9, speed: 1, temp: '15°C', composition: 'Terrestrial' },
    { name: 'Mars', color: 0xdd4422, size: 0.5, distance: 12, speed: 0.5, temp: '-65°C', composition: 'Terrestrial' },
    { name: 'Jupiter', color: 0xd8ca9d, size: 3.5, distance: 18, speed: 0.08, temp: '-110°C', composition: 'Gas Giant' },
    { name: 'Saturn', color: 0xcfa574, size: 3, distance: 26, speed: 0.03, hasRing: true, temp: '-140°C', composition: 'Gas Giant' },
    { name: 'Uranus', color: 0x99ffff, size: 1.5, distance: 32, speed: 0.02, temp: '-195°C', composition: 'Ice Giant' },
    { name: 'Neptune', color: 0x3333ff, size: 1.5, distance: 38, speed: 0.01, temp: '-200°C', composition: 'Ice Giant' },
];

// --- SHADERS ---

const SUN_VERTEX_SHADER = `
varying vec2 vUv;
varying vec3 vPosition;
varying vec3 vLayer0;
varying vec3 vLayer1;
varying vec3 vLayer2;

uniform float uTime;

mat2 rotate(float a) {
    float s = sin(a);
    float c = cos(a);
    return mat2(c, -s, s, c);
}

void main() {
    vPosition = position;
    vUv = uv;
    
    float t = uTime * 0.05;
    
    mat2 rot0 = rotate(t);
    vec3 p0 = position;
    p0.yz = rot0 * p0.yz;
    vLayer0 = p0;
    
    mat2 rot1 = rotate(t * 1.5 + 10.0);
    vec3 p1 = position;
    p1.xz = rot1 * p1.xz;
    vLayer1 = p1;
    
    mat2 rot2 = rotate(t * 2.0 + 20.0);
    vec3 p2 = position;
    p2.xy = rot2 * p2.xy;
    vLayer2 = p2;
    
    gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;

const SUN_FRAGMENT_SHADER = `
uniform float uTime;
varying vec3 vPosition;
varying vec3 vLayer0;
varying vec3 vLayer1;
varying vec3 vLayer2;

// Pseudo-random hash
float hash(vec3 p) {
    p = fract(p * 0.3183099 + .1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

// 3D Noise
float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
                   mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
                   mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}

// Fractal Brownian Motion
float fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    vec3 shift = vec3(100);
    for (int i = 0; i < 4; ++i) {
        v += a * noise(p);
        p = p * 2.0 + shift;
        a *= 0.5;
    }
    return v;
}

void main() {
    // Mix noise layers for dynamic plasma
    float brightness = fbm(vLayer0 * 3.0) + fbm(vLayer1 * 3.0) + fbm(vLayer2 * 3.0);
    brightness = brightness * 0.4 + 0.2;
    
    vec3 orange = vec3(1.0, 0.4, 0.0);
    vec3 yellow = vec3(1.0, 0.9, 0.4);
    vec3 red = vec3(0.5, 0.0, 0.0);
    
    vec3 col = mix(red, orange, brightness);
    col = mix(col, yellow, smoothstep(0.85, 1.3, brightness));
    
    gl_FragColor = vec4(col, 1.0);
}
`;

export const VoxelCanvas: React.FC<VoxelCanvasProps> = ({ onReady }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const requestRef = useRef<number>(0);
  const detectRef = useRef<number>(0);
  
  // Hover State
  const [hoveredPlanetName, setHoveredPlanetName] = useState<string | null>(null);
  const [cursorPos, setCursorPos] = useState<{x: number, y: number}>({ x: 0, y: 0 });
  const [interactionMode, setInteractionMode] = useState<'idle' | 'orbit' | 'time' | 'zoom' | 'inspect' | 'light'>('idle');
  
  // Focus State
  const [focusedPlanet, setFocusedPlanet] = useState<PlanetConfig | null>(null);
  const [scanProgress, setScanProgress] = useState(0);

  // Refs for animation loop to avoid stale state closures
  const focusedPlanetRef = useRef<PlanetConfig | null>(null);
  const hoverStartTimeRef = useRef<number>(0);
  const lastHoveredRef = useRef<string | null>(null);

  useEffect(() => {
    if (!containerRef.current || !videoRef.current || !canvasRef.current) return;

    // --- THREE.JS SETUP ---
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x010103); 
    scene.fog = new THREE.FogExp2(0x010103, 0.005); 

    const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.set(0, 30, 45);
    camera.lookAt(0, 0, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    containerRef.current.appendChild(renderer.domElement);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();

    // --- LIGHTING ---
    const ambientLight = new THREE.AmbientLight(0x222222);
    scene.add(ambientLight);

    const sunLight = new THREE.PointLight(0xffaa00, 3.0, 150);
    sunLight.position.set(0, 0, 0);
    scene.add(sunLight);
    
    // Rim lights for aesthetic pop
    const rimLight = new THREE.DirectionalLight(0xff0099, 0.5);
    rimLight.position.set(-50, 20, -50);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0x00f3ff, 0.5);
    fillLight.position.set(50, -20, 50);
    scene.add(fillLight);

    // --- GOD LIGHT (User Controlled) ---
    const godLight = new THREE.SpotLight(0xffffff, 0, 100, Math.PI / 6, 0.3, 1);
    godLight.position.set(0, 0, 0);
    godLight.castShadow = false;
    scene.add(godLight);
    
    const godLightTarget = new THREE.Object3D();
    scene.add(godLightTarget);
    godLight.target = godLightTarget;

    // --- COMET SYSTEM ---
    const cometGroup = new THREE.Group();
    scene.add(cometGroup);

    // Comet Head
    const cometHead = new THREE.Mesh(
        new THREE.SphereGeometry(0.6, 16, 16),
        new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    cometGroup.add(cometHead);
    
    // Comet Glow
    const cometGlow = new THREE.Mesh(
        new THREE.SphereGeometry(2, 16, 16),
        new THREE.MeshBasicMaterial({ color: 0x00f3ff, transparent: true, opacity: 0.15, blending: THREE.AdditiveBlending })
    );
    cometGroup.add(cometGlow);

    // Comet Tail
    const cometTailGeo = new THREE.ConeGeometry(0.8, 20, 32, 1, true); 
    // Align tail along -Z axis so it trails behind when looking at target
    cometTailGeo.rotateX(Math.PI / 2); // Point faces +Z
    cometTailGeo.translate(0, 0, -10); // Move so point is at 0 (head) and extends backwards
    
    const cometTail = new THREE.Mesh(
        cometTailGeo,
        new THREE.MeshBasicMaterial({ color: 0x00f3ff, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    cometGroup.add(cometTail);
    
    cometGroup.visible = false;
    
    let cometActive = false;
    let cometElapsed = 0;
    const cometDuration = 8; // seconds to cross system
    const cometStart = new THREE.Vector3();
    const cometEnd = new THREE.Vector3();

    // --- GALAXY BACKGROUND (Procedural) ---
    const galaxyParticles = 4000;
    const galaxyGeo = new THREE.BufferGeometry();
    const galaxyPos = new Float32Array(galaxyParticles * 3);
    const galaxyColors = new Float32Array(galaxyParticles * 3);
    const color1 = new THREE.Color(0x00f3ff); // Cyan
    const color2 = new THREE.Color(0xff0099); // Magenta
    const color3 = new THREE.Color(0xaa00ff); // Purple

    for(let i=0; i<galaxyParticles; i++) {
        const branchAngle = (i % 3) * ((2 * Math.PI) / 3);
        const radius = Math.random() * 100 + 10;
        const spinAngle = radius * 0.05;
        
        const randomX = Math.pow(Math.random(), 3) * (Math.random() < 0.5 ? 1 : -1) * 10;
        const randomY = (Math.random() - 0.5) * (100 - radius) * 0.2; 
        const randomZ = Math.pow(Math.random(), 3) * (Math.random() < 0.5 ? 1 : -1) * 10;

        const x = Math.cos(branchAngle + spinAngle) * radius + randomX;
        const y = randomY; 
        const z = Math.sin(branchAngle + spinAngle) * radius + randomZ;

        galaxyPos[i*3] = x;
        galaxyPos[i*3+1] = y;
        galaxyPos[i*3+2] = z;

        const mixedColor = color1.clone().lerp(color2, Math.random()).lerp(color3, Math.random());
        galaxyColors[i*3] = mixedColor.r;
        galaxyColors[i*3+1] = mixedColor.g;
        galaxyColors[i*3+2] = mixedColor.b;
    }

    galaxyGeo.setAttribute('position', new THREE.BufferAttribute(galaxyPos, 3));
    galaxyGeo.setAttribute('color', new THREE.BufferAttribute(galaxyColors, 3));
    const galaxyMat = new THREE.PointsMaterial({ 
        size: 0.3, 
        vertexColors: true, 
        transparent: true, 
        opacity: 0.8,
        blending: THREE.AdditiveBlending 
    });
    const galaxy = new THREE.Points(galaxyGeo, galaxyMat);
    scene.add(galaxy);

    // --- SOLAR SYSTEM GROUP ---
    const solarSystem = new THREE.Group();
    scene.add(solarSystem);

    // DYNAMIC SUN
    const sunGeo = new THREE.SphereGeometry(2.5, 64, 64);
    const sunUniforms = {
        uTime: { value: 0 }
    };
    const sunMat = new THREE.ShaderMaterial({
        uniforms: sunUniforms,
        vertexShader: SUN_VERTEX_SHADER,
        fragmentShader: SUN_FRAGMENT_SHADER
    });
    const sun = new THREE.Mesh(sunGeo, sunMat);
    
    // Sun Outer Glow (Dynamic)
    const sunGlowGeo = new THREE.SphereGeometry(3.2, 64, 64);
    const sunGlowMat = new THREE.MeshBasicMaterial({ 
        color: 0xff6600, 
        transparent: true, 
        opacity: 0.3, 
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending
    });
    const sunGlow = new THREE.Mesh(sunGlowGeo, sunGlowMat);
    sun.add(sunGlow);
    
    // Sun Inner Corona (Dynamic)
    const sunCoronaGeo = new THREE.SphereGeometry(2.7, 64, 64);
    const sunCoronaMat = new THREE.MeshBasicMaterial({
        color: 0xffcc00,
        transparent: true,
        opacity: 0.5,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending
    });
    const sunCorona = new THREE.Mesh(sunCoronaGeo, sunCoronaMat);
    sun.add(sunCorona);

    solarSystem.add(sun);

    // --- ASTEROID BELT ---
    // Between Mars (12) and Jupiter (18)
    const asteroidCount = 1500;
    const asteroidGeo = new THREE.IcosahedronGeometry(0.1, 0);
    const asteroidMat = new THREE.MeshStandardMaterial({ 
        color: 0x888888, 
        roughness: 0.8, 
        metalness: 0.2 
    });
    const asteroids = new THREE.InstancedMesh(asteroidGeo, asteroidMat, asteroidCount);
    
    const dummy = new THREE.Object3D();
    for(let i=0; i<asteroidCount; i++) {
        const angle = Math.random() * Math.PI * 2;
        // Distribute between 13 and 17
        const distance = 13 + Math.random() * 4;
        const height = (Math.random() - 0.5) * 1; // Slight vertical spread
        
        dummy.position.set(
            Math.cos(angle) * distance,
            height,
            Math.sin(angle) * distance
        );
        
        dummy.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
        const scale = 0.5 + Math.random() * 1.5;
        dummy.scale.set(scale, scale, scale);
        
        dummy.updateMatrix();
        asteroids.setMatrixAt(i, dummy.matrix);
    }
    solarSystem.add(asteroids);

    const planetMeshes: THREE.Mesh[] = [];
    const planetPivots: THREE.Group[] = [];
    
    // Texture Generation Helper
    const createPlanetTexture = (data: PlanetConfig) => {
        const size = 1024; // Resolution for detail
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        const baseColor = new THREE.Color(data.color);
        
        // Base fill
        ctx.fillStyle = '#' + baseColor.getHexString();
        ctx.fillRect(0, 0, size, size);

        if (data.composition === 'Terrestrial') {
            // 1. Surface Texturing (Noise Rectangles)
            for(let i=0; i<4000; i++) {
                const x = Math.random() * size;
                const y = Math.random() * size;
                const w = Math.random() * 8 + 4;
                const h = Math.random() * 4 + 2;
                
                // Color Variation
                const shade = (Math.random() - 0.5) * 0.15;
                const col = baseColor.clone().offsetHSL(0, 0, shade);
                ctx.fillStyle = '#' + col.getHexString();
                ctx.globalAlpha = 0.25;
                ctx.fillRect(x, y, w, h);
            }
            ctx.globalAlpha = 1.0;

            // 2. Planet Specific Features
            if (data.name === 'Earth') {
                // Procedural Continents (Green/Brown Blobs)
                for(let i=0; i<30; i++) {
                    const cx = Math.random() * size;
                    const cy = Math.random() * size;
                    const r = Math.random() * 120 + 30;
                    
                    // Irregular shape via vertex path
                    ctx.beginPath();
                    for(let j=0; j<=12; j++) {
                        const angle = (j/12) * Math.PI * 2;
                        const radius = r + (Math.random() - 0.5) * 50;
                        const px = cx + Math.cos(angle) * radius;
                        const py = cy + Math.sin(angle) * radius;
                        if (j===0) ctx.moveTo(px, py);
                        else ctx.lineTo(px, py);
                    }
                    ctx.closePath();
                    // Mix of Land colors
                    ctx.fillStyle = Math.random() > 0.4 ? '#2e8b57' : '#8b4513';
                    ctx.fill();
                }

                // Clouds (White Semi-transparent Blobs)
                for(let i=0; i<150; i++) {
                    const cx = Math.random() * size;
                    const cy = Math.random() * size;
                    const r = Math.random() * 50 + 10;
                    ctx.fillStyle = 'rgba(255,255,255,0.35)';
                    ctx.beginPath();
                    ctx.arc(cx, cy, r, 0, Math.PI*2);
                    ctx.fill();
                }
            } else {
                // Craters for Mars, Mercury, etc.
                const craterCount = data.name === 'Mercury' ? 600 : (data.name === 'Mars' ? 350 : 80);
                
                // Dust overlay for Mars
                if (data.name === 'Mars') {
                     ctx.fillStyle = 'rgba(180, 60, 20, 0.1)';
                     ctx.fillRect(0,0,size,size);
                }

                for(let i=0; i<craterCount; i++) {
                    const cx = Math.random() * size;
                    const cy = Math.random() * size;
                    const r = Math.random() * (data.name === 'Mars' ? 12 : 6) + 3;
                    
                    // Crater shadow (Rim)
                    ctx.beginPath();
                    ctx.arc(cx, cy, r, 0, Math.PI*2);
                    ctx.fillStyle = 'rgba(0,0,0,0.3)';
                    ctx.fill();

                    // Inner crater floor (Slightly darker than base, shifted)
                    ctx.beginPath();
                    ctx.arc(cx + r*0.15, cy + r*0.15, r * 0.85, 0, Math.PI*2);
                    ctx.fillStyle = '#' + baseColor.clone().offsetHSL(0, 0, -0.05).getHexString();
                    ctx.fill();
                }
            }
        } else if (data.composition === 'Gas Giant' || data.composition === 'Ice Giant') {
            // Enhanced Banding
            // Iterate vertical pixels to create smooth bands modulated by noise
            for(let y=0; y<size; y++) {
                const ny = y / size;
                
                // Base Banding pattern
                // Use sine waves with different frequencies for "stripes"
                let intensity = 0.5 + 0.5 * Math.sin(ny * Math.PI * (data.name === 'Jupiter' ? 12 : 24));
                
                // Add Turbulence/Noise to bands
                // Simple pseudo-noise: sin(y * freq) * cos(y * freq2)
                const turbulence = Math.sin(y * 0.02) * Math.cos(y * 0.05) * 0.2;
                intensity += turbulence;
                
                const col = baseColor.clone();
                
                if (data.name === 'Jupiter') {
                    // Jupiter specific palette: Beige/White/Brown
                    // Toggle base tone based on band position
                    if (Math.sin(ny * 30 + Math.sin(ny*10)*2) > 0) {
                        col.setHex(0xd8ca9d); // Beige-ish
                    } else {
                        col.setHex(0xa59186); // Brown-ish
                    }
                    // Lighten based on intensity
                    col.lerp(new THREE.Color(0xffffff), intensity * 0.4);
                } else if (data.name === 'Saturn') {
                     // Gold/Yellow variations
                     col.offsetHSL(0, 0, intensity * 0.15);
                } else {
                    // Ice Giants: Subtle bands
                     col.offsetHSL(0, 0, intensity * 0.08);
                }

                ctx.fillStyle = '#' + col.getHexString();
                ctx.fillRect(0, y, size, 1);
            }
            
            // Great Red Spot for Jupiter
            if (data.name === 'Jupiter') {
                const spotX = size * 0.7;
                const spotY = size * 0.65;
                const rx = 90;
                const ry = 45;
                
                // Draw layered ellipses for the storm
                for(let i=0; i<12; i++) {
                    ctx.beginPath();
                    ctx.ellipse(spotX, spotY, rx - i*5, ry - i*3, 0.1, 0, Math.PI*2);
                    // Vary color: Dark Red vs Orange
                    ctx.fillStyle = i % 2 === 0 ? 'rgba(160, 50, 40, 0.15)' : 'rgba(200, 100, 60, 0.15)';
                    ctx.fill();
                    
                    // Swirl lines
                    if (i % 3 === 0) {
                        ctx.strokeStyle = 'rgba(80, 20, 20, 0.1)';
                        ctx.lineWidth = 2;
                        ctx.stroke();
                    }
                }
            }
        }

        return new THREE.CanvasTexture(canvas);
    };

    PLANETS.forEach((data, index) => {
        // Orbit Path
        const orbitGeo = new THREE.BufferGeometry();
        const pts = [];
        for(let i=0; i<=128; i++) {
            const theta = (i/128) * Math.PI * 2;
            pts.push(Math.cos(theta) * data.distance, 0, Math.sin(theta) * data.distance);
        }
        orbitGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
        const orbitMat = new THREE.LineBasicMaterial({ color: 0x444444, transparent: true, opacity: 0.2 });
        const orbit = new THREE.LineLoop(orbitGeo, orbitMat);
        orbit.rotation.x = Math.PI / 2; 
        solarSystem.add(orbit);

        const pivot = new THREE.Group();
        solarSystem.add(pivot);
        planetPivots.push(pivot);

        const geometry = new THREE.SphereGeometry(data.size, 64, 64);
        const texture = createPlanetTexture(data);
        
        const material = new THREE.MeshStandardMaterial({ 
            map: texture,
            color: 0xffffff, // White to let texture color show
            roughness: data.composition === 'Terrestrial' ? 0.9 : 0.4,
            metalness: data.name === 'Earth' ? 0.3 : 0.1,
            emissive: data.color,
            emissiveIntensity: 0.05
        });
        
        const planet = new THREE.Mesh(geometry, material);
        planet.position.set(data.distance, 0, 0);
        planet.userData = { name: data.name, index: index };
        
        // Atmosphere for Earth & Venus
        if (data.name === 'Earth' || data.name === 'Venus') {
            const atmoGeo = new THREE.SphereGeometry(data.size * 1.15, 64, 64);
            const atmoColor = data.name === 'Earth' ? 0x0088ff : 0xffaa00;
            const atmoMat = new THREE.MeshBasicMaterial({
                color: atmoColor,
                transparent: true,
                opacity: data.name === 'Venus' ? 0.3 : 0.15,
                blending: THREE.AdditiveBlending,
                side: THREE.FrontSide
            });
            const atmo = new THREE.Mesh(atmoGeo, atmoMat);
            planet.add(atmo);
        }

        // Enhanced Rings (Saturn)
        if (data.hasRing) {
            const ringGeo = new THREE.RingGeometry(data.size * 1.4, data.size * 2.5, 64);
            const ringMat = new THREE.MeshStandardMaterial({ 
                color: 0xcfa574, 
                side: THREE.DoubleSide, 
                transparent: true, 
                opacity: 0.8,
                roughness: 0.6,
                metalness: 0.2
            });
            // Adjust UVs for texture if we had one, but simple geometry works well with high segments
            const ring = new THREE.Mesh(ringGeo, ringMat);
            ring.rotation.x = Math.PI / 2;
            planet.add(ring);
            
            // Inner faint ring
            const innerRingGeo = new THREE.RingGeometry(data.size * 1.1, data.size * 1.35, 64);
            const innerRingMat = new THREE.MeshBasicMaterial({
                color: 0xcfa574,
                side: THREE.DoubleSide,
                transparent: true,
                opacity: 0.3
            });
            const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
            innerRing.rotation.x = Math.PI / 2;
            planet.add(innerRing);
        }

        pivot.add(planet);
        planetMeshes.push(planet);
    });

    // --- GESTURE STATE ---
    let handLandmarks: any[] | null = null;
    let cameraAngle = Math.PI / 4;
    let cameraElevation = Math.PI / 6;
    let cameraRadius = 50; 

    // Interaction Modes State (Refs for Animation Loop)
    let isOrbitingRef = false;
    let lastHandPos = { x: 0, y: 0 };
    let isControllingTimeRef = false;
    let systemRotationOffset = 0;
    let lastPinchX = 0;
    let isZoomingRef = false;
    let lastPinchY = 0;
    let isInspectingRef = false;
    let isLightingRef = false;

    // --- MEDIAPIPE SETUP ---
    const Hands = (window as any).Hands;
    if (!Hands) return;

    const hands = new Hands({
      locateFile: (file: string) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1646424915/${file}`
    });

    hands.setOptions({
      maxNumHands: 1,
      modelComplexity: 1,
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5
    });

    hands.onResults((results: Results) => {
      if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
        handLandmarks = results.multiHandLandmarks[0];
        drawHandOverlay(results, true);
      } else {
        handLandmarks = null;
        drawHandOverlay(results, false);
        setHoveredPlanetName(null);
      }
    });

    const drawHandOverlay = (results: Results, hasHand: boolean) => {
        const ctx = canvasRef.current?.getContext('2d');
        if (!ctx || !canvasRef.current) return;
        
        ctx.save();
        ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
        
        // Video feed
        ctx.globalAlpha = 0.5;
        ctx.drawImage(results.image, 0, 0, canvasRef.current.width, canvasRef.current.height);
        ctx.globalAlpha = 1.0;

        // Scanlines
        ctx.fillStyle = "rgba(0, 243, 255, 0.05)";
        for(let i=0; i<canvasRef.current.height; i+=3) {
            ctx.fillRect(0, i, canvasRef.current.width, 1);
        }

        if (hasHand) {
            const indexTip = results.multiHandLandmarks[0][8];
            const x = indexTip.x * canvasRef.current.width;
            const y = indexTip.y * canvasRef.current.height;
            
            // Update Cursor Pos for UI Overlay
            setCursorPos({ x: (1 - indexTip.x) * window.innerWidth, y: indexTip.y * window.innerHeight });

            const time = Date.now() / 150;
            const pulse = (Math.sin(time) * 0.5) + 0.5; 

            let strokeColor = '#00f3ff';
            let radius = 10;
            let lineWidth = 3;

            if (isControllingTimeRef) {
                strokeColor = '#ff0099';
                radius = 12 + (pulse * 4);
                lineWidth = 4;
            } else if (isZoomingRef) {
                strokeColor = '#00ff41'; // Neon Green
                radius = 12 + (pulse * 4);
                lineWidth = 4;
            } else if (isOrbitingRef) {
                strokeColor = '#eaff00';
            } else if (isInspectingRef) {
                strokeColor = '#ffffff';
                radius = 20;
                lineWidth = 2;
            } else if (isLightingRef) {
                strokeColor = '#ffffff'; // White for light
                radius = 25 + (pulse * 5);
                lineWidth = 2;
            }

            ctx.strokeStyle = strokeColor;
            ctx.lineWidth = lineWidth;
            ctx.beginPath();
            
            if (isInspectingRef) {
                // Reticle for Inspecting
                ctx.arc(x, y, radius, 0, Math.PI * 2);
                ctx.moveTo(x, y - radius - 5); ctx.lineTo(x, y - radius + 5);
                ctx.moveTo(x, y + radius + 5); ctx.lineTo(x, y + radius - 5);
                ctx.moveTo(x - radius - 5, y); ctx.lineTo(x - radius + 5, y);
                ctx.moveTo(x + radius + 5, y); ctx.lineTo(x + radius - 5, y);
                ctx.stroke();
                
                // Progress Ring if scanning
                const progress = (Date.now() - hoverStartTimeRef.current) / 1500;
                if (hoverStartTimeRef.current > 0 && progress < 1 && !focusedPlanetRef.current) {
                    ctx.beginPath();
                    ctx.arc(x, y, radius + 8, -Math.PI / 2, (-Math.PI / 2) + (Math.PI * 2 * progress));
                    ctx.strokeStyle = '#00f3ff';
                    ctx.lineWidth = 4;
                    ctx.stroke();
                    
                    setScanProgress(progress * 100);
                } else {
                    setScanProgress(0);
                }

                // Inner dot
                ctx.fillStyle = '#00f3ff';
                ctx.beginPath();
                ctx.arc(x, y, 2, 0, Math.PI * 2);
                ctx.fill();
            } else if (isLightingRef) {
                // God Light Cursor (Glowing Ring)
                ctx.shadowBlur = 20;
                ctx.shadowColor = "white";
                ctx.arc(x, y, radius, 0, Math.PI * 2);
                ctx.stroke();
                ctx.shadowBlur = 0;
                
                // Rays
                ctx.beginPath();
                for(let i=0; i<8; i++) {
                   const angle = (Date.now() / 500) + (i * (Math.PI / 4));
                   const rx = x + Math.cos(angle) * (radius + 10);
                   const ry = y + Math.sin(angle) * (radius + 10);
                   ctx.moveTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
                   ctx.lineTo(rx, ry);
                }
                ctx.stroke();

            } else {
                // Standard Cursor
                ctx.arc(x, y, radius, 0, Math.PI * 2);
                const crossSize = 15 + ((isControllingTimeRef || isZoomingRef) ? pulse * 5 : 0);
                
                if (isZoomingRef) {
                    ctx.moveTo(x, y - crossSize); ctx.lineTo(x - 5, y - crossSize + 5);
                    ctx.moveTo(x, y - crossSize); ctx.lineTo(x + 5, y - crossSize + 5);
                    ctx.moveTo(x, y + crossSize); ctx.lineTo(x - 5, y + crossSize - 5);
                    ctx.moveTo(x, y + crossSize); ctx.lineTo(x + 5, y + crossSize - 5);
                    ctx.moveTo(x, y - crossSize); ctx.lineTo(x, y + crossSize);
                } else {
                    ctx.moveTo(x - crossSize, y); ctx.lineTo(x + crossSize, y);
                    ctx.moveTo(x, y - crossSize); ctx.lineTo(x, y + crossSize);
                }
                ctx.stroke();
            }

            if (isControllingTimeRef || isZoomingRef) {
                ctx.fillStyle = strokeColor;
                ctx.globalAlpha = 0.2 + (pulse * 0.3);
                ctx.fill();
                ctx.globalAlpha = 1.0;
            }

            ctx.font = "10px Orbitron";
            ctx.fillStyle = "#ffffff";
            let status = "TRACKING";
            if (isOrbitingRef) status = "CAM ORBIT";
            else if (isControllingTimeRef) status = "TIME SCRUB";
            else if (isZoomingRef) status = "ZOOM LENS";
            else if (isInspectingRef) status = "INSPECT MODE";
            else if (isLightingRef) status = "GOD LIGHT";
            
            ctx.fillText(status, x + 15, y - 15);
        }
        ctx.restore();
    };

    const startCamera = async () => {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' } });
            if (videoRef.current) {
                videoRef.current.srcObject = stream;
                await new Promise(r => videoRef.current!.onloadedmetadata = r);
                videoRef.current.play();
                onReady();
                startDetection();
            }
        } catch (e) { console.error(e); }
    };

    let isDetecting = true;
    const startDetection = async () => {
        const detectLoop = async () => {
            if (!isDetecting) return;
            if (videoRef.current && videoRef.current.readyState >= 2) {
                await hands.send({ image: videoRef.current });
            }
            detectRef.current = requestAnimationFrame(detectLoop);
        };
        detectLoop();
    };

    startCamera();

    // --- ANIMATION LOOP ---
    const clock = new THREE.Clock();
    let currentHoverName: string | null = null;
    const tempVec = new THREE.Vector3();

    const animate = () => {
      requestRef.current = requestAnimationFrame(animate);
      const delta = clock.getDelta();
      const time = clock.getElapsedTime();

      // Environment Rotation
      galaxy.rotation.y = time * 0.01;
      
      // Update Sun Shader Time
      sunUniforms.uTime.value = time;
      
      // Animate Sun Glows
      if (sunGlow) {
          const scale = 1 + Math.sin(time * 2) * 0.02;
          sunGlow.scale.set(scale, scale, scale);
          sunGlow.rotation.z -= delta * 0.05;
      }
      if (sunCorona) {
          const scale = 1 + Math.cos(time * 1.5) * 0.03;
          sunCorona.scale.set(scale, scale, scale);
          sunCorona.rotation.z += delta * 0.1;
      }
      
      // Animate Asteroids
      if (asteroids) {
          asteroids.rotation.y = time * 0.05 + (systemRotationOffset * 0.05);
      }

      // Animate Comet
      if (!cometActive) {
          // Trigger chance
          if (Math.random() < 0.001) { 
             cometActive = true;
             cometElapsed = 0;
             cometGroup.visible = true;
             
             // Spawn random start position on a shell
             const r = 100 + Math.random() * 50;
             const theta = Math.random() * Math.PI * 2;
             const phi = Math.acos((Math.random() * 2) - 1);
             
             cometStart.setFromSphericalCoords(r, phi, theta);
             
             // End point somewhat opposite
             cometEnd.copy(cometStart).negate().add(new THREE.Vector3(
                 (Math.random() - 0.5) * 80, 
                 (Math.random() - 0.5) * 80, 
                 (Math.random() - 0.5) * 80
             ));
          }
      } else {
          cometElapsed += delta;
          const progress = cometElapsed / cometDuration;
          
          if (progress >= 1) {
              cometActive = false;
              cometGroup.visible = false;
          } else {
              cometGroup.position.lerpVectors(cometStart, cometEnd, progress);
              cometGroup.lookAt(cometEnd);
              
              // Dynamic opacity/scale for effect
              const fade = Math.sin(progress * Math.PI); // Fade in then out smoothly
              (cometTail.material as THREE.MeshBasicMaterial).opacity = 0.1 * fade;
              (cometGlow.material as THREE.MeshBasicMaterial).opacity = 0.2 * fade;
          }
      }

      // Interaction Logic
      if (handLandmarks) {
        const indexTip = handLandmarks[8];
        
        // --- Raycasting for Hover (Only active in Inspect Mode or when idle) ---
        pointer.x = (1 - indexTip.x) * 2 - 1;
        pointer.y = -(indexTip.y) * 2 + 1;

        raycaster.setFromCamera(pointer, camera);
        
        // Check intersections
        const intersects = raycaster.intersectObjects(planetMeshes);

        // Hover & Selection Logic
        if (intersects.length > 0 && isInspectingRef && !focusedPlanetRef.current) {
            const hit = intersects[0].object as THREE.Mesh;
            const data = hit.userData;
            
            if (currentHoverName !== data.name) {
                // New hover started
                playToolSwitchSound();
                currentHoverName = data.name;
                setHoveredPlanetName(data.name);
                hoverStartTimeRef.current = Date.now();
                lastHoveredRef.current = data.name;
            } else if (lastHoveredRef.current === data.name) {
                // Continuing hover - check dwell time
                const dwellTime = Date.now() - hoverStartTimeRef.current;
                if (dwellTime > 1500) { // 1.5s to select
                    // Trigger Selection
                    playBuildSound();
                    const planetData = PLANETS[data.index];
                    focusedPlanetRef.current = planetData;
                    setFocusedPlanet(planetData);
                }
            }

            // Visual feedback
            hit.scale.lerp(new THREE.Vector3(1.5, 1.5, 1.5), 0.1);
            const mat = hit.material as THREE.MeshStandardMaterial;
            mat.emissiveIntensity = THREE.MathUtils.lerp(mat.emissiveIntensity, 0.8, 0.1);
            document.body.style.cursor = 'help';

        } else {
            // Reset hover state if we lost intersection
            if (currentHoverName !== null && !focusedPlanetRef.current) {
                currentHoverName = null;
                setHoveredPlanetName(null);
                hoverStartTimeRef.current = 0;
                lastHoveredRef.current = null;
                document.body.style.cursor = 'default';
            }
        }

        // --- Gesture Control ---
        
        // 1. Orbit (Fist) - Breaks Focus
        if (isFist(handLandmarks)) {
            if (!isOrbitingRef) {
                isOrbitingRef = true;
                setInteractionMode('orbit');
                lastHandPos = { x: indexTip.x, y: indexTip.y };
                // Break Focus
                if (focusedPlanetRef.current) {
                    focusedPlanetRef.current = null;
                    setFocusedPlanet(null);
                }
            } else {
                const dx = indexTip.x - lastHandPos.x;
                const dy = indexTip.y - lastHandPos.y;
                cameraAngle += dx * 5;
                cameraElevation = Math.max(0.1, Math.min(Math.PI/2 - 0.1, cameraElevation + dy * 5));
                lastHandPos = { x: indexTip.x, y: indexTip.y };
            }
            isControllingTimeRef = false;
            isZoomingRef = false;
            isInspectingRef = false;
            isLightingRef = false;
            document.body.style.cursor = 'grabbing';
        } 
        // 2. Time (Two Fingers)
        else if (isTwoFingers(handLandmarks)) {
            if (!isControllingTimeRef) {
                isControllingTimeRef = true;
                setInteractionMode('time');
                playBuildSound(); 
                lastPinchX = indexTip.x;
            } else {
                const dx = indexTip.x - lastPinchX;
                systemRotationOffset += dx * 10; 
                lastPinchX = indexTip.x;
            }
            isOrbitingRef = false;
            isZoomingRef = false;
            isInspectingRef = false;
            isLightingRef = false;
            document.body.style.cursor = 'col-resize';
        }
        // 3. Zoom (Pinch) - Breaks Focus
        else if (isPinching(handLandmarks)) {
             if (!isZoomingRef) {
                isZoomingRef = true;
                setInteractionMode('zoom');
                playToolSwitchSound();
                lastPinchY = indexTip.y;
                // Break Focus
                if (focusedPlanetRef.current) {
                    focusedPlanetRef.current = null;
                    setFocusedPlanet(null);
                }
            } else {
                const dy = indexTip.y - lastPinchY;
                const zoomSpeed = 80;
                cameraRadius = Math.max(10, Math.min(150, cameraRadius + dy * zoomSpeed));
                lastPinchY = indexTip.y;
            }
            isOrbitingRef = false;
            isControllingTimeRef = false;
            isInspectingRef = false;
            isLightingRef = false;
            document.body.style.cursor = 'ns-resize';
        }
        // 4. God Light (Open Palm) - NEW
        else if (isOpenPalm(handLandmarks)) {
            if (!isLightingRef) {
                isLightingRef = true;
                setInteractionMode('light');
                playToolSwitchSound();
            }
            isOrbitingRef = false;
            isControllingTimeRef = false;
            isZoomingRef = false;
            isInspectingRef = false;
        }
        // 5. Inspect (One Finger Pointing)
        else if (isPointing(handLandmarks)) {
            if (!isInspectingRef) {
                isInspectingRef = true;
                setInteractionMode('inspect');
            }
            isOrbitingRef = false;
            isControllingTimeRef = false;
            isZoomingRef = false;
            isLightingRef = false;
        }
        else {
            isOrbitingRef = false;
            isControllingTimeRef = false;
            isZoomingRef = false;
            isInspectingRef = false;
            isLightingRef = false;
            setInteractionMode('idle');
            // If focused, cursor is default, else driven by hover logic
            if (!currentHoverName) document.body.style.cursor = 'default';
        }
      }
      
      // Update God Light
      if (isLightingRef && handLandmarks) {
         godLight.intensity = THREE.MathUtils.lerp(godLight.intensity, 80, 0.1);
         const palm = handLandmarks[9]; // Middle finger MCP (palm center approximation)
         
         const ndcX = (1 - palm.x) * 2 - 1;
         const ndcY = -palm.y * 2 + 1;
         
         // Position light "near" the camera
         const vector = new THREE.Vector3(ndcX, ndcY, 0.5);
         vector.unproject(camera);
         const dir = vector.sub(camera.position).normalize();
         const distance = 10;
         const pos = camera.position.clone().add(dir.multiplyScalar(distance));
         
         godLight.position.copy(pos);
         
         // Aim the light along the ray from camera through cursor
         raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
         const targetPos = raycaster.ray.at(50, new THREE.Vector3());
         godLightTarget.position.copy(targetPos);
         
      } else {
         godLight.intensity = THREE.MathUtils.lerp(godLight.intensity, 0, 0.1);
      }

      // Update Planet Positions
      planetPivots.forEach((pivot, i) => {
          const planetData = PLANETS[i];
          const angle = (time * planetData.speed * 0.2) + (systemRotationOffset * planetData.speed);
          pivot.rotation.y = angle;
          
          const planet = planetMeshes[i];
          planet.rotation.y += delta;
      });
      
      // Reset planet scaling/emission if not hovered AND not focused
      planetMeshes.forEach((mesh, i) => {
         // Keep highlighted if it's the focused planet or the currently hovered one
         const isHighlighted = (focusedPlanetRef.current?.name === mesh.userData.name) || (currentHoverName === mesh.userData.name);
         
         if (!isHighlighted) {
             mesh.scale.lerp(new THREE.Vector3(1, 1, 1), 0.1);
             const mat = mesh.material as THREE.MeshStandardMaterial;
             mat.emissiveIntensity = THREE.MathUtils.lerp(mat.emissiveIntensity, 0.05, 0.1);
         }
      });

      // Camera Control Logic
      if (focusedPlanetRef.current) {
          // Find the planet mesh and calculate world position
          const idx = PLANETS.indexOf(focusedPlanetRef.current);
          if (idx !== -1) {
              const targetPlanet = planetMeshes[idx];
              targetPlanet.getWorldPosition(tempVec);
              
              // Calculate a focus offset relative to the sun (0,0,0) to keep camera 'outside'
              // Vector from Sun to Planet
              const dir = tempVec.clone().normalize();
              // Position camera 'behind' the planet relative to sun, and slightly up
              // Distance of 5 units from planet surface roughly
              const camTargetPos = tempVec.clone().add(dir.multiplyScalar(8)).add(new THREE.Vector3(0, 3, 0));
              
              camera.position.lerp(camTargetPos, 0.05);
              camera.lookAt(tempVec);
          }
      } else {
          // Standard Orbit/Zoom Control
          const cx = cameraRadius * Math.sin(cameraElevation) * Math.sin(cameraAngle);
          const cy = cameraRadius * Math.cos(cameraElevation);
          const cz = cameraRadius * Math.sin(cameraElevation) * Math.cos(cameraAngle);
          camera.position.lerp(new THREE.Vector3(cx, cy, cz), 0.1);
          camera.lookAt(0, 0, 0);
      }

      renderer.render(scene, camera);
    };

    animate();

    const handleResize = () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      isDetecting = false;
      window.removeEventListener('resize', handleResize);
      renderer.dispose();
      cancelAnimationFrame(requestRef.current);
      cancelAnimationFrame(detectRef.current);
      if(containerRef.current) containerRef.current.innerHTML = '';
      if(videoRef.current?.srcObject) (videoRef.current.srcObject as MediaStream).getTracks().forEach(t => t.stop());
      hands.close();
    };
  }, []); 

  // Helper to get planet info for chart (Hover)
  const activePlanet = hoveredPlanetName ? PLANETS.find(p => p.name === hoveredPlanetName) : null;

  return (
    <>
      <div ref={containerRef} className="absolute inset-0 z-0 bg-[#050510]" />
      
      {/* Detailed View (When Focused) - Center Screen */}
      {focusedPlanet && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-40">
            <div className="bg-black/90 border border-[#00f3ff] p-8 max-w-2xl w-full mx-10 shadow-[0_0_50px_rgba(0,243,255,0.3)] backdrop-blur-xl clip-path-polygon flex gap-8">
                {/* Visual Representation (Circle) */}
                <div className="w-48 h-48 rounded-full border-2 border-[#00f3ff] shadow-[0_0_20px_#00f3ff] animate-pulse relative flex items-center justify-center bg-black">
                     <div className="text-4xl text-[#00f3ff] font-bold">{focusedPlanet.name.substring(0,2)}</div>
                     {/* Rotating Rings */}
                     <div className="absolute inset-0 border border-[#ff0099]/30 rounded-full animate-spin-slow" style={{ animationDuration: '10s' }}></div>
                     <div className="absolute -inset-4 border border-[#00f3ff]/20 rounded-full animate-spin-reverse-slow" style={{ animationDuration: '15s' }}></div>
                </div>
                
                {/* Info Content */}
                <div className="flex-1 text-left">
                    <h1 className="text-5xl font-bold text-white uppercase tracking-widest font-mono mb-2">{focusedPlanet.name}</h1>
                    <div className="h-1 w-24 bg-[#ff0099] mb-6"></div>
                    
                    <div className="grid grid-cols-2 gap-4 text-sm font-mono text-[#a0a0a0]">
                        <div>
                            <span className="block text-[#00f3ff] text-xs">CLASSIFICATION</span>
                            <span className="text-white text-lg">{focusedPlanet.composition}</span>
                        </div>
                        <div>
                            <span className="block text-[#00f3ff] text-xs">SURFACE TEMP</span>
                            <span className="text-white text-lg">{focusedPlanet.temp}</span>
                        </div>
                        <div>
                             <span className="block text-[#00f3ff] text-xs">ORBITAL DISTANCE</span>
                             <span className="text-white text-lg">{focusedPlanet.distance} AU</span>
                        </div>
                        <div>
                             <span className="block text-[#00f3ff] text-xs">RELATIVE MASS</span>
                             <span className="text-white text-lg">{focusedPlanet.size}x Earth</span>
                        </div>
                    </div>
                    
                    <div className="mt-8 text-xs text-[#00f3ff]/60 border-t border-[#00f3ff]/20 pt-2 flex justify-between">
                         <span>SYSTEM DATA: ACCURATE</span>
                         <span className="animate-pulse">/// TRANSMISSION ACTIVE ///</span>
                    </div>
                </div>
            </div>
        </div>
      )}

      {/* Floating Hover Chart (Only in Inspect Mode AND NOT Focused) */}
      {interactionMode === 'inspect' && activePlanet && !focusedPlanet && (
        <div 
            className="absolute z-30 pointer-events-none transition-all duration-200"
            style={{ left: cursorPos.x + 40, top: cursorPos.y - 20 }}
        >
            <div className="bg-black/90 border-l-4 border-[#00f3ff] p-4 shadow-[0_0_30px_rgba(0,243,255,0.2)] backdrop-blur-md min-w-[200px] clip-path-polygon-right">
                <div className="flex items-center justify-between mb-2">
                    <h2 className="text-2xl font-bold text-white uppercase tracking-widest font-mono">{activePlanet.name}</h2>
                    {scanProgress > 0 && <div className="text-[#00f3ff] text-xs font-bold">{Math.floor(scanProgress)}%</div>}
                </div>
                
                <div className="space-y-1 text-xs font-mono text-[#a0a0a0]">
                   <div className="flex justify-between border-b border-gray-800 pb-1">
                      <span>TYPE</span>
                      <span className="text-white">{activePlanet.composition}</span>
                   </div>
                   <div className="flex justify-between border-b border-gray-800 pb-1">
                      <span>TEMP</span>
                      <span className="text-white">{activePlanet.temp}</span>
                   </div>
                </div>

                <div className="absolute -left-[5px] top-4 w-2 h-2 bg-[#00f3ff]"></div>
                {scanProgress > 0 ? (
                    <div className="mt-3 h-1 w-full bg-gray-900 rounded-full overflow-hidden">
                        <div className="h-full bg-[#00f3ff] transition-all duration-75 ease-linear" style={{ width: `${scanProgress}%` }}></div>
                    </div>
                ) : (
                    <div className="text-[9px] text-[#00f3ff]/60 mt-2 text-right">HOLD TO INSPECT...</div>
                )}
            </div>
            
            <div className="absolute right-full top-6 w-10 h-[1px] bg-[#00f3ff]/50"></div>
            <div className="absolute right-full top-6 w-1 h-1 bg-white rounded-full translate-x-1/2 -translate-y-1/2"></div>
        </div>
      )}

      {/* Basic Label (Scanning...) */}
      {!activePlanet && interactionMode === 'inspect' && !focusedPlanet && (
           <div 
             className="absolute z-30 pointer-events-none text-[#00f3ff]/50 text-xs font-mono tracking-widest"
             style={{ left: cursorPos.x + 20, top: cursorPos.y }}
           >
             SCANNING...
           </div>
      )}

      <video ref={videoRef} className="hidden" playsInline />
      <canvas 
        ref={canvasRef} 
        width={320} height={240}
        className="absolute bottom-4 right-4 w-64 h-48 rounded-md border border-[#00f3ff]/30 shadow-[0_0_20px_rgba(0,243,255,0.1)] z-10 bg-black/80 backdrop-blur-sm transform scale-x-[-1]" 
      />
      <div className="absolute bottom-4 right-4 w-64 h-48 pointer-events-none z-20 border-t border-b border-[#00f3ff]/50 mix-blend-overlay"></div>
    </>
  );
};