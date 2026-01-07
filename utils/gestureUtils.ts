import { Landmark } from '../types';

export const calculateDistance = (p1: Landmark, p2: Landmark): number => {
  return Math.sqrt(
    Math.pow(p1.x - p2.x, 2) + 
    Math.pow(p1.y - p2.y, 2) + 
    Math.pow(p1.z - p2.z, 2)
  );
};

export const isPinching = (landmarks: Landmark[]): boolean => {
  const thumbTip = landmarks[4];
  const indexTip = landmarks[8];
  const distance = calculateDistance(thumbTip, indexTip);
  return distance < 0.05; // Threshold for pinch
};

export const isFist = (landmarks: Landmark[]): boolean => {
  // Check if fingertips are below PIP joints (closer to wrist) for middle, ring, pinky
  // Note: Y coordinates increase downwards in MediaPipe
  const tips = [12, 16, 20]; // Middle, Ring, Pinky tips
  const pips = [10, 14, 18]; // Middle, Ring, Pinky PIPs
  
  // Also check if index is curled (optional, but "Fist" implies all fingers)
  const indexTip = landmarks[8];
  const indexPip = landmarks[6];
  
  const isIndexCurled = indexTip.y > indexPip.y;

  const areOthersCurled = tips.every((tipIdx, i) => {
    return landmarks[tipIdx].y > landmarks[pips[i]].y; 
  });

  // Check thumb position for a tighter fist check
  const thumbTip = landmarks[4];
  const middlePip = landmarks[10];
  const isThumbTucked = thumbTip.x < middlePip.x; // Assumes right hand or simple relative check

  return isIndexCurled && areOthersCurled;
};

export const isTwoFingers = (landmarks: Landmark[]): boolean => {
  // "Victory" or "Peace" sign: Index and Middle extended, Ring and Pinky curled.
  const indexTip = landmarks[8];
  const indexPip = landmarks[6];
  const middleTip = landmarks[12];
  const middlePip = landmarks[10];
  const ringTip = landmarks[16];
  const ringPip = landmarks[14];
  const pinkyTip = landmarks[20];
  const pinkyPip = landmarks[18];

  const isIndexExtended = indexTip.y < indexPip.y;
  const isMiddleExtended = middleTip.y < middlePip.y;
  const isRingCurled = ringTip.y > ringPip.y;
  const isPinkyCurled = pinkyTip.y > pinkyPip.y;

  return isIndexExtended && isMiddleExtended && isRingCurled && isPinkyCurled;
};

export const isPointing = (landmarks: Landmark[]): boolean => {
  // Index extended, others curled
  const indexTip = landmarks[8];
  const indexPip = landmarks[6];
  const middleTip = landmarks[12];
  const middlePip = landmarks[10];
  const ringTip = landmarks[16];
  const ringPip = landmarks[14];
  const pinkyTip = landmarks[20];
  const pinkyPip = landmarks[18];

  const isIndexExtended = indexTip.y < indexPip.y;
  const isMiddleCurled = middleTip.y > middlePip.y;
  const isRingCurled = ringTip.y > ringPip.y;
  const isPinkyCurled = pinkyTip.y > pinkyPip.y;

  return isIndexExtended && isMiddleCurled && isRingCurled && isPinkyCurled;
};

export const isOpenPalm = (landmarks: Landmark[]): boolean => {
  // Check if all fingers are extended (Tip above PIP)
  const tips = [8, 12, 16, 20];
  const pips = [6, 10, 14, 18];
  
  return tips.every((tipIdx, i) => {
    return landmarks[tipIdx].y < landmarks[pips[i]].y;
  });
};