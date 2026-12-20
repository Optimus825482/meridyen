import React from 'react';

export const PixelBanner: React.FC = () => {
  return (
    <div className="pro-banner" aria-hidden="true">
      {/* Drifting pixel clouds */}
      <div className="pro-banner-clouds absolute inset-x-0 top-0 h-10 flex w-[200%]">
        {[0, 1].map((dup) => (
          <svg
            key={dup}
            viewBox="0 0 600 40"
            preserveAspectRatio="none"
            className="w-1/2 h-full"
            shapeRendering="crispEdges"
          >
            {/* Cloud 1 */}
            <rect x="40" y="10" width="24" height="6" fill="#fffdf9" opacity="0.92" />
            <rect x="34" y="14" width="36" height="8" fill="#fffdf9" opacity="0.92" />
            {/* Cloud 2 */}
            <rect x="190" y="6" width="30" height="6" fill="#fffdf9" opacity="0.88" />
            <rect x="180" y="12" width="50" height="8" fill="#fffdf9" opacity="0.88" />
            {/* Cloud 3 */}
            <rect x="360" y="12" width="22" height="5" fill="#fffdf9" opacity="0.9" />
            <rect x="352" y="16" width="38" height="7" fill="#fffdf9" opacity="0.9" />
            {/* Cloud 4 */}
            <rect x="510" y="8" width="28" height="6" fill="#fffdf9" opacity="0.85" />
            <rect x="502" y="14" width="44" height="7" fill="#fffdf9" opacity="0.85" />
          </svg>
        ))}
      </div>

      {/* Layered pixel hills */}
      <svg
        viewBox="0 0 960 68"
        preserveAspectRatio="xMidYMax slice"
        className="absolute inset-0 w-full h-full"
        shapeRendering="crispEdges"
      >
        {/* Far hills */}
        <path
          d="M0 44 H60 V36 H130 V40 H220 V30 H310 V38 H410 V44 H510 V34 H610 V40 H700 V32 H800 V38 H900 V44 H960 V68 H0 Z"
          fill="#b8d9be"
        />
        {/* Near hills */}
        <path
          d="M0 50 H90 V44 H170 V48 H280 V42 H370 V48 H480 V44 H580 V50 H680 V42 H760 V48 H870 V44 H960 V68 H0 Z"
          fill="#97c49e"
        />
        {/* Little wooden pixel trees & tufts */}
        <rect x="116" y="34" width="4" height="10" fill="#b86f50" />
        <rect x="110" y="24" width="16" height="10" fill="#6ca177" />
        <rect x="114" y="20" width="8" height="4" fill="#82b68b" />

        <rect x="446" y="36" width="4" height="10" fill="#b86f50" />
        <rect x="440" y="26" width="16" height="10" fill="#6ca177" />
        <rect x="444" y="22" width="8" height="4" fill="#82b68b" />

        <rect x="786" y="34" width="4" height="10" fill="#b86f50" />
        <rect x="780" y="24" width="16" height="10" fill="#6ca177" />
        <rect x="784" y="20" width="8" height="4" fill="#82b68b" />

        {/* Wooden fence posts */}
        {[200, 224, 248, 272, 620, 644, 668].map((x) => (
          <g key={x}>
            <rect x={x} y="47" width="4" height="10" fill="#b86f50" />
            <rect x={x} y="47" width="4" height="2" fill="#e4a672" />
          </g>
        ))}
        <rect x="200" y="50" width="76" height="2" fill="#e4a672" />
        <rect x="620" y="50" width="52" height="2" fill="#e4a672" />

        {/* Ground grass & earth */}
        <rect x="0" y="56" width="960" height="4" fill="#77ac7f" />
        <rect x="0" y="60" width="960" height="8" fill="#d79b6a" />
        <rect x="0" y="60" width="960" height="2" fill="#e4a672" />
      </svg>

      {/* Walking pixel developer sprite */}
      <svg
        width="24"
        height="24"
        viewBox="0 0 12 12"
        className="pro-banner-sprite pro-sprite-walk-1"
        shapeRendering="crispEdges"
      >
        {/* Hair */}
        <rect x="4" y="1" width="4" height="2" fill="#232840" />
        {/* Head */}
        <rect x="4" y="3" width="4" height="3" fill="#f5d0b5" />
        <rect x="7" y="4" width="1" height="1" fill="#232840" />
        {/* Jacket */}
        <rect x="3" y="6" width="6" height="3" fill="#9a5438" />
        <rect x="4" y="6" width="4" height="2" fill="#e4a672" />
        {/* Legs */}
        <rect x="4" y="9" width="2" height="3" fill="#232840" />
        <rect x="6" y="9" width="2" height="2" fill="#3c4159" />
      </svg>

      {/* Walking pixel cow sprite */}
      <svg
        width="28"
        height="20"
        viewBox="0 0 14 10"
        className="pro-banner-sprite pro-sprite-walk-2"
        shapeRendering="crispEdges"
      >
        <rect x="2" y="3" width="8" height="4" fill="#fffdf9" />
        <rect x="4" y="3" width="3" height="2" fill="#232840" />
        <rect x="10" y="2" width="3" height="3" fill="#fffdf9" />
        <rect x="11" y="3" width="1" height="1" fill="#232840" />
        <rect x="10" y="4" width="3" height="2" fill="#f2b8b5" />
        <rect x="3" y="7" width="1" height="3" fill="#3c4159" />
        <rect x="8" y="7" width="1" height="3" fill="#3c4159" />
        <rect x="1" y="4" width="1" height="2" fill="#5b6075" />
      </svg>

      {/* Walking pixel chicken sprite */}
      <svg
        width="16"
        height="16"
        viewBox="0 0 8 8"
        className="pro-banner-sprite pro-sprite-walk-3"
        shapeRendering="crispEdges"
      >
        <rect x="2" y="2" width="4" height="4" fill="#fffdf9" />
        <rect x="3" y="1" width="2" height="1" fill="#b86f50" />
        <rect x="6" y="3" width="1" height="1" fill="#e4a672" />
        <rect x="5" y="2" width="1" height="1" fill="#232840" />
        <rect x="3" y="6" width="1" height="2" fill="#e4a672" />
        <rect x="5" y="6" width="1" height="2" fill="#e4a672" />
      </svg>
    </div>
  );
};
