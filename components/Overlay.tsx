import React from 'react';

export const Overlay: React.FC = () => {
  return (
    <div className="absolute inset-0 pointer-events-none flex flex-col justify-between p-6 z-20">
      
      {/* Top Bar */}
      <div className="flex justify-between items-start pointer-events-auto">
        
        {/* Instructions Panel */}
        <div className="relative group">
          <div className="absolute -inset-0.5 bg-gradient-to-r from-[#00f3ff] to-[#ff0099] opacity-75 blur transition duration-200 group-hover:opacity-100"></div>
          <div className="relative bg-black p-5 border border-[#00f3ff]/30 max-w-sm">
            {/* Corner Accents */}
            <div className="absolute top-0 left-0 w-full h-[1px] bg-[#00f3ff]"></div>
            <div className="absolute bottom-0 right-0 w-8 h-8 border-b border-r border-[#ff0099]"></div>
            
            <h1 className="text-xl font-bold text-white mb-4 tracking-widest uppercase border-b border-gray-800 pb-2">
              <span className="text-[#00f3ff]">SOLAR</span>VIEW <span className="text-xs text-[#ff0099] align-top">SYS</span>
            </h1>
            
            <ul className="text-xs text-[#a0a0a0] font-mono space-y-3">
              <li className="flex items-center">
                <span className="w-1.5 h-1.5 bg-[#eaff00] shadow-[0_0_5px_#eaff00] mr-3"></span>
                <span><strong className="text-white">FIST + DRAG:</strong> Orbit Camera</span>
              </li>
              <li className="flex items-center">
                <span className="w-1.5 h-1.5 bg-[#ff0099] shadow-[0_0_5px_#ff0099] mr-3"></span>
                <span><strong className="text-white">TWO FINGERS:</strong> Time Travel</span>
              </li>
              <li className="flex items-center">
                <span className="w-1.5 h-1.5 bg-[#00ff41] shadow-[0_0_5px_#00ff41] mr-3"></span>
                <span><strong className="text-white">PINCH:</strong> Zoom In/Out</span>
              </li>
              <li className="flex items-center">
                <span className="w-1.5 h-1.5 bg-[#ffffff] shadow-[0_0_5px_#ffffff] mr-3"></span>
                <span><strong className="text-white">POINT:</strong> Inspect Planet</span>
              </li>
            </ul>
          </div>
        </div>
      </div>

      {/* Center Reticle / HUD Elements */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[600px] pointer-events-none opacity-20 border border-[#00f3ff]/20 rounded-full"></div>
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[400px] pointer-events-none opacity-10 border-l border-r border-[#00f3ff]"></div>

      {/* Decorative Cyberpunk Elements */}
      <div className="absolute bottom-6 left-6 text-[#00f3ff]/40 font-mono text-xs z-0 pointer-events-none">
        SECTOR: 001-SOL <br/>
        STATUS: SIMULATION ACTIVE
      </div>

      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 text-[#ff0099]/60 font-mono text-[10px] tracking-[0.5em] animate-pulse">
        /// GESTURE INTERFACE ACTIVE ///
      </div>
    </div>
  );
};