import React, { useState } from 'react';
import { VoxelCanvas } from './components/VoxelCanvas';
import { Overlay } from './components/Overlay';

export default function App() {
  const [isReady, setIsReady] = useState(false);

  return (
    <div className="relative w-full h-screen overflow-hidden bg-[#050510] text-white">
      <VoxelCanvas 
        onReady={() => setIsReady(true)}
      />
      
      {isReady && (
        <Overlay />
      )}
      
      {!isReady && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#050510] z-50">
          <div className="relative z-10 text-center p-10 border border-[#00f3ff] bg-black/80 shadow-[0_0_30px_rgba(0,243,255,0.2)] max-w-md clip-path-polygon">
            <div className="absolute top-0 left-0 w-2 h-2 bg-[#00f3ff]"></div>
            <div className="absolute top-0 right-0 w-2 h-2 bg-[#00f3ff]"></div>
            <div className="absolute bottom-0 left-0 w-2 h-2 bg-[#00f3ff]"></div>
            <div className="absolute bottom-0 right-0 w-2 h-2 bg-[#00f3ff]"></div>
            
            <div className="mb-6 relative">
              <div className="animate-spin rounded-full h-16 w-16 border-t-2 border-b-2 border-[#00f3ff] mx-auto shadow-[0_0_15px_#00f3ff]"></div>
            </div>
            
            <h2 className="text-3xl font-bold mb-2 tracking-widest text-white uppercase drop-shadow-[0_0_5px_rgba(255,255,255,0.8)]">
              System <span className="text-[#00f3ff]">Boot</span>
            </h2>
            <p className="text-[#00f3ff]/70 text-sm font-mono mt-4">Initializing Stellar Map...</p>
            <p className="text-gray-500 text-xs mt-2 animate-pulse">Waiting for Bioscan</p>
          </div>
          
          {/* Background Grid Effect for Loader */}
          <div className="absolute inset-0 z-0 opacity-20" 
               style={{
                 backgroundImage: 'linear-gradient(#00f3ff 1px, transparent 1px), linear-gradient(90deg, #00f3ff 1px, transparent 1px)',
                 backgroundSize: '40px 40px',
                 transform: 'perspective(500px) rotateX(60deg) translateY(100px) scale(2)'
               }}>
          </div>
        </div>
      )}
    </div>
  );
}