import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { isTwoFingers, isFist, isPinching, isPointing } from '../utils/gestureUtils';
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
    { name: 'Mercury', color: 0xA5A5A5, size: 0.4, distance: 4, speed: 4.1, temp: '167°C', composition: 'Terrestrial' },
    { name: 'Venus', color: 0xFFC649, size: 0.9, distance: 6, speed: 1.6, temp: '464°C', composition: 'Terrestrial' },
    { name: 'Earth', color: 0x00f3ff, size: 1, distance: 9, speed: 1, temp: '15°C', composition: 'Terrestrial' },
    { name: 'Mars', color: 0xff0055, size: 0.5, distance: 12, speed: 0.5, temp: '-65°C', composition: 'Terrestrial' },
    { name: 'Jupiter', color: 0xeaff00, size: 3.5, distance: 18, speed: 0.08, temp: '-110°C', composition: 'Gas Giant' },
    { name: 'Saturn', color: 0xff0099, size: 3, distance: 26, speed: 0.03, hasRing: true, temp: '-140°C', composition: 'Gas Giant' },
    { name: 'Uranus', color: 0x00ff41, size: 1.5, distance: 32, speed: 0.02, temp: '-195°C', composition: 'Ice Giant' },
    { name: 'Neptune', color: 0x0000FF, size: 1.5, distance: 38, speed: 0.01, temp: '-200°C', composition: 'Ice Giant' },
];

export const VoxelCanvas: React.FC<VoxelCanvasProps> = ({ onReady }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const requestRef = useRef<number>(0);
  const detectRef = useRef<number>(0);
  
  // Hover State
  const [hoveredPlanetName, setHoveredPlanetName] = useState<string | null>(null);
  const [cursorPos, setCursorPos] = useState<{x: number, y: number}>({ x: 0, y: 0 });
  const [interactionMode, setInteractionMode] = useState<'idle' | 'orbit' | 'time' | 'zoom' | 'inspect'>('idle');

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
    renderer.toneMappingExposure = 1.2;
    containerRef.current.appendChild(renderer.domElement);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();

    // --- LIGHTING ---
    const ambientLight = new THREE.AmbientLight(0x111111);
    scene.add(ambientLight);

    const sunLight = new THREE.PointLight(0xffffff, 2, 100);
    sunLight.position.set(0, 0, 0);
    scene.add(sunLight);
    
    const rimLight = new THREE.DirectionalLight(0xff0099, 0.8);
    rimLight.position.set(-50, 20, -50);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0x00f3ff, 0.8);
    fillLight.position.set(50, -20, 50);
    scene.add(fillLight);

    // --- GALAXY BACKGROUND (Procedural) ---
    const galaxyParticles = 3000;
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
        const randomY = Math.pow(Math.random(), 3) * (Math.random() < 0.5 ? 1 : -1) * 10;
        const randomZ = Math.pow(Math.random(), 3) * (Math.random() < 0.5 ? 1 : -1) * 10;

        const x = Math.cos(branchAngle + spinAngle) * radius + randomX;
        const y = (Math.random() - 0.5) * (100 - radius) * 0.2; 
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
        size: 0.4, 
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

    const sunGeo = new THREE.SphereGeometry(2.5, 32, 32);
    const sunMat = new THREE.MeshBasicMaterial({ color: 0xffaa00 });
    const sun = new THREE.Mesh(sunGeo, sunMat);
    const sunGlowGeo = new THREE.SphereGeometry(3, 32, 32);
    const sunGlowMat = new THREE.MeshBasicMaterial({ color: 0xffaa00, transparent: true, opacity: 0.3, side: THREE.BackSide });
    const sunGlow = new THREE.Mesh(sunGlowGeo, sunGlowMat);
    sun.add(sunGlow);
    solarSystem.add(sun);

    const planetMeshes: THREE.Mesh[] = [];
    const planetPivots: THREE.Group[] = [];
    const originalScales: number[] = [];

    PLANETS.forEach((data, index) => {
        const orbitGeo = new THREE.BufferGeometry();
        const pts = [];
        for(let i=0; i<=64; i++) {
            const theta = (i/64) * Math.PI * 2;
            pts.push(Math.cos(theta) * data.distance, 0, Math.sin(theta) * data.distance);
        }
        orbitGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
        const orbitMat = new THREE.LineBasicMaterial({ color: 0x333333, transparent: true, opacity: 0.3 });
        const orbit = new THREE.LineLoop(orbitGeo, orbitMat);
        orbit.rotation.x = Math.PI / 2; 
        solarSystem.add(orbit);

        const pivot = new THREE.Group();
        solarSystem.add(pivot);
        planetPivots.push(pivot);

        const geometry = new THREE.SphereGeometry(data.size, 32, 32);
        const material = new THREE.MeshStandardMaterial({ 
            color: data.color, 
            roughness: 0.4,
            metalness: 0.5,
            emissive: data.color,
            emissiveIntensity: 0.2
        });
        const planet = new THREE.Mesh(geometry, material);
        planet.position.set(data.distance, 0, 0);
        planet.userData = { name: data.name, index: index };
        
        if (data.hasRing) {
            const ringGeo = new THREE.RingGeometry(data.size * 1.4, data.size * 2.2, 32);
            const ringMat = new THREE.MeshBasicMaterial({ color: data.color, side: THREE.DoubleSide, transparent: true, opacity: 0.6 });
            const ring = new THREE.Mesh(ringGeo, ringMat);
            ring.rotation.x = Math.PI / 2;
            planet.add(ring);
        }

        pivot.add(planet);
        planetMeshes.push(planet);
        originalScales.push(data.size);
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
                
                // Inner dot
                ctx.fillStyle = '#00f3ff';
                ctx.beginPath();
                ctx.arc(x, y, 2, 0, Math.PI * 2);
                ctx.fill();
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

    const animate = () => {
      requestRef.current = requestAnimationFrame(animate);
      const delta = clock.getDelta();
      const time = clock.getElapsedTime();

      // Environment Rotation
      galaxy.rotation.y = time * 0.01;

      // Interaction Logic
      if (handLandmarks) {
        const indexTip = handLandmarks[8];
        
        // --- Raycasting for Hover (Only active in Inspect Mode or when idle) ---
        pointer.x = (1 - indexTip.x) * 2 - 1;
        pointer.y = -(indexTip.y) * 2 + 1;

        raycaster.setFromCamera(pointer, camera);
        
        // We only check for intersections if we are inspecting to show the chart
        const intersects = raycaster.intersectObjects(planetMeshes);

        if (intersects.length > 0 && isInspectingRef) {
            const hit = intersects[0].object as THREE.Mesh;
            const data = hit.userData;
            
            const targetScale = originalScales[data.index] * 1.5;
            hit.scale.lerp(new THREE.Vector3(1.5, 1.5, 1.5), 0.1);
            const mat = hit.material as THREE.MeshStandardMaterial;
            mat.emissiveIntensity = THREE.MathUtils.lerp(mat.emissiveIntensity, 0.8, 0.1);

            if (currentHoverName !== data.name) {
                playToolSwitchSound();
                currentHoverName = data.name;
                setHoveredPlanetName(data.name);
                document.body.style.cursor = 'help';
            }
        } else {
            if (currentHoverName !== null) {
                currentHoverName = null;
                setHoveredPlanetName(null);
                document.body.style.cursor = 'default';
            }
        }

        // --- Gesture Control ---
        
        // 1. Orbit (Fist)
        if (isFist(handLandmarks)) {
            if (!isOrbitingRef) {
                isOrbitingRef = true;
                setInteractionMode('orbit');
                lastHandPos = { x: indexTip.x, y: indexTip.y };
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
            document.body.style.cursor = 'col-resize';
        }
        // 3. Zoom (Pinch)
        else if (isPinching(handLandmarks)) {
             if (!isZoomingRef) {
                isZoomingRef = true;
                setInteractionMode('zoom');
                playToolSwitchSound();
                lastPinchY = indexTip.y;
            } else {
                const dy = indexTip.y - lastPinchY;
                const zoomSpeed = 80;
                cameraRadius = Math.max(10, Math.min(150, cameraRadius + dy * zoomSpeed));
                lastPinchY = indexTip.y;
            }
            isOrbitingRef = false;
            isControllingTimeRef = false;
            isInspectingRef = false;
            document.body.style.cursor = 'ns-resize';
        }
        // 4. Inspect (One Finger Pointing)
        else if (isPointing(handLandmarks)) {
            if (!isInspectingRef) {
                isInspectingRef = true;
                setInteractionMode('inspect');
                // Don't play sound continuously
            }
            isOrbitingRef = false;
            isControllingTimeRef = false;
            isZoomingRef = false;
        }
        else {
            isOrbitingRef = false;
            isControllingTimeRef = false;
            isZoomingRef = false;
            isInspectingRef = false;
            setInteractionMode('idle');
            if (!currentHoverName) document.body.style.cursor = 'default';
        }
      }

      // Reset Planets if not hovered
      planetMeshes.forEach((mesh, i) => {
         if (mesh.userData.name !== currentHoverName) {
             mesh.scale.lerp(new THREE.Vector3(1, 1, 1), 0.1);
             const mat = mesh.material as THREE.MeshStandardMaterial;
             mat.emissiveIntensity = THREE.MathUtils.lerp(mat.emissiveIntensity, 0.2, 0.1);
         }
      });

      // Update Planet Positions
      planetPivots.forEach((pivot, i) => {
          const planetData = PLANETS[i];
          const angle = (time * planetData.speed * 0.2) + (systemRotationOffset * planetData.speed);
          pivot.rotation.y = angle;
          
          const planet = planetMeshes[i];
          planet.rotation.y += delta;
      });

      const cx = cameraRadius * Math.sin(cameraElevation) * Math.sin(cameraAngle);
      const cy = cameraRadius * Math.cos(cameraElevation);
      const cz = cameraRadius * Math.sin(cameraElevation) * Math.cos(cameraAngle);
      camera.position.lerp(new THREE.Vector3(cx, cy, cz), 0.1);
      camera.lookAt(0, 0, 0);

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

  // Helper to get planet info for chart
  const activePlanet = hoveredPlanetName ? PLANETS.find(p => p.name === hoveredPlanetName) : null;

  return (
    <>
      <div ref={containerRef} className="absolute inset-0 z-0 bg-[#050510]" />
      
      {/* Planetary Info Chart (Only in Inspect Mode) */}
      {interactionMode === 'inspect' && activePlanet && (
        <div 
            className="absolute z-30 pointer-events-none transition-all duration-200"
            style={{ left: cursorPos.x + 40, top: cursorPos.y - 20 }}
        >
            <div className="bg-black/90 border-l-4 border-[#00f3ff] p-4 shadow-[0_0_30px_rgba(0,243,255,0.2)] backdrop-blur-md min-w-[200px] clip-path-polygon-right">
                <div className="flex items-center justify-between mb-2">
                    <h2 className="text-2xl font-bold text-white uppercase tracking-widest font-mono">{activePlanet.name}</h2>
                    <div className="text-[10px] text-[#00f3ff] border border-[#00f3ff] px-1 rounded-sm">ID: {Math.floor(activePlanet.size * 100)}</div>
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
                   <div className="flex justify-between border-b border-gray-800 pb-1">
                      <span>DIST</span>
                      <span className="text-white">{activePlanet.distance} AU</span>
                   </div>
                   <div className="flex justify-between pt-1">
                      <span>MASS</span>
                      <span className="text-white">{activePlanet.size.toFixed(2)}x Earth</span>
                   </div>
                </div>

                {/* Decorative Tech UI */}
                <div className="absolute -left-[5px] top-4 w-2 h-2 bg-[#00f3ff]"></div>
                <div className="mt-3 h-1 w-full bg-gray-900 rounded-full overflow-hidden">
                    <div className="h-full bg-[#00f3ff] animate-pulse w-[70%]"></div>
                </div>
                <div className="text-[9px] text-[#00f3ff]/60 mt-1 text-right">ANALYZING ATMOSPHERE...</div>
            </div>
            
            {/* Connecting Line to Cursor */}
            <div className="absolute right-full top-6 w-10 h-[1px] bg-[#00f3ff]/50"></div>
            <div className="absolute right-full top-6 w-1 h-1 bg-white rounded-full translate-x-1/2 -translate-y-1/2"></div>
        </div>
      )}

      {/* Basic Label (Non-Inspect Mode, keeps existing functionality just in case) */}
      {!activePlanet && interactionMode === 'inspect' && (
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