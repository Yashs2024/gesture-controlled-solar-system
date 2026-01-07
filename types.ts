export type Tool = 'interact'; // Simplified to single mode

export interface PlanetConfig {
  name: string;
  color: number;
  size: number;
  distance: number; // Distance from sun
  speed: number; // Orbit speed multiplier
  hasRing?: boolean;
  temp?: string;
  composition?: string;
}

export interface HandGesture {
  isPinching: boolean;
  isFist: boolean;
  isOpenPalm: boolean;
  pointerX: number; // Normalized 0-1
  pointerY: number; // Normalized 0-1
}

// Minimal types for MediaPipe
export interface Landmark {
  x: number;
  y: number;
  z: number;
}