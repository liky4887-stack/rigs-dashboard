/*
 * Procedural stand-in for the assembly film: a stylised land rig at sunset,
 * one SVG group per part. The scroll stage fades and rises each group at
 * that part's scroll window, so the rig builds bottom to top exactly as the
 * 8-second film will. When the film is generated it replaces this whole
 * component (the stage already prefers a video when one is set); until then
 * this keeps the choreography — and the hotspot geometry — testable.
 *
 * Content frame: viewBox "-60 -90 1320 990" (the 1200x900 drawing with
 * headroom for the fixed top bar). Hotspot coordinates in
 * src/data/parts.ts are measured in the drawing's own coordinates; the
 * stage subtracts the frame origin when it places them.
 */
import { forwardRef } from "react";

const RIM = "rgba(238, 243, 248, .38)";
const BODY = "#182b3e";
const BODY2 = "#122031";
const STEEL = "#d7e1ea";
const RED = "#b34a44";
const GOLD = "#e3a857";

export const RigSilhouette = forwardRef<SVGSVGElement, { register: (id: string) => (el: SVGGElement | null) => void }>(
  function RigSilhouette({ register }, ref) {
    return (
      <svg ref={ref} viewBox="-60 -90 1320 990" preserveAspectRatio="xMidYMid slice" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} aria-hidden="true">
        <defs>
          <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#0c1622" />
            <stop offset="0.45" stopColor="#1a2c42" />
            <stop offset="0.72" stopColor="#4a3340" />
            <stop offset="0.88" stopColor="#8a4a3a" />
            <stop offset="1" stopColor="#c97a3f" />
          </linearGradient>
          <radialGradient id="sun" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#f0b268" stopOpacity="0.9" />
            <stop offset="0.4" stopColor="#e08a4c" stopOpacity="0.45" />
            <stop offset="1" stopColor="#e08a4c" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="ground" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1a2229" />
            <stop offset="1" stopColor="#0b1118" />
          </linearGradient>
          <linearGradient id="steel" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#eef3f8" />
            <stop offset="0.5" stopColor="#b9c7d4" />
            <stop offset="1" stopColor="#8fa2b3" />
          </linearGradient>
        </defs>

        {/* Sky, sun, distant field — always present, the film's opening frame. */}
        <rect width="1200" height="900" fill="url(#sky)" />
        <circle cx="600" cy="780" r="300" fill="url(#sun)" />
        <g opacity="0.5" fill="#0d1620">
          <path d="M1116 790 L1122 646 L1130 646 L1136 790 Z" />
          <path d="M1106 666 L1146 666 L1140 678 L1112 678 Z" />
          <circle cx="1126" cy="634" r="9" fill="#e08a4c" opacity="0.8" />
          <path d="M60 790 L88 700 L116 790 Z" opacity="0.7" />
        </g>
        <rect y="782" width="1200" height="118" fill="url(#ground)" />
        <ellipse cx="600" cy="786" rx="430" ry="11" fill="#000" opacity="0.35" />

        {/* Substructure */}
        <g data-part="substructure" ref={register("substructure")}>
          <path d="M470 784 L490 700 L710 700 L730 784 Z" fill={BODY} stroke={RIM} strokeWidth="2" />
          <path d="M470 784 L730 784" stroke={RIM} strokeWidth="3" />
          <path d="M505 784 L515 700 M555 784 L560 700 M645 784 L640 700 M695 784 L685 700" stroke={RIM} strokeWidth="1.4" opacity="0.7" />
          <path d="M490 742 L710 742" stroke={RIM} strokeWidth="1.2" opacity="0.6" />
        </g>

        {/* Mud tanks, back row behind the mud equipment */}
        <g data-part="mud-tanks" ref={register("mud-tanks")}>
          {[775, 847, 919].map((x) => (
            <g key={x}>
              <rect x={x} y="700" width="60" height="72" rx="5" fill={BODY2} stroke={RIM} strokeWidth="1.6" />
              <ellipse cx={x + 30} cy="700" rx="30" ry="7" fill={BODY} stroke={RIM} strokeWidth="1.4" />
              <path d={`M${x + 13} 700 L${x + 13} 772 M${x + 47} 700 L${x + 47} 772`} stroke={RIM} strokeWidth="1" opacity="0.5" />
            </g>
          ))}
        </g>

        {/* Mud pumps, front row */}
        <g data-part="mud-pumps" ref={register("mud-pumps")}>
          <rect x="852" y="738" width="78" height="48" rx="4" fill={BODY} stroke={RIM} strokeWidth="1.6" />
          <circle cx="872" cy="762" r="10" fill="none" stroke={RIM} strokeWidth="1.5" />
          <circle cx="902" cy="762" r="10" fill="none" stroke={RIM} strokeWidth="1.5" />
          <path d="M918 738 L918 722 L930 722 L930 738" fill="none" stroke={RIM} strokeWidth="1.4" />
        </g>

        {/* Shale shakers, front row */}
        <g data-part="shale-shakers" ref={register("shale-shakers")}>
          <path d="M748 790 L748 734 L834 720 L834 790 Z" fill={BODY2} stroke={RIM} strokeWidth="1.6" />
          <path d="M754 740 L828 728 M754 756 L828 744" stroke={RIM} strokeWidth="1.1" opacity="0.7" />
          <path d="M748 748 L712 724" stroke={RIM} strokeWidth="2" />
        </g>

        {/* BOP stack on the wellhead, under the floor */}
        <g data-part="bop" ref={register("bop")}>
          <rect x="576" y="718" width="48" height="18" rx="3" fill={RED} stroke="#7e2f2b" strokeWidth="1.5" />
          <rect x="582" y="736" width="36" height="14" rx="3" fill={RED} stroke="#7e2f2b" strokeWidth="1.5" />
          <rect x="588" y="750" width="24" height="12" rx="3" fill={RED} stroke="#7e2f2b" strokeWidth="1.5" />
          <path d="M600 718 L600 700" stroke={RIM} strokeWidth="2" />
        </g>

        {/* Drill floor */}
        <g data-part="drill-floor" ref={register("drill-floor")}>
          <rect x="455" y="682" width="290" height="18" rx="3" fill={BODY} stroke={RIM} strokeWidth="2" />
          <path d="M455 682 L455 660 M745 682 L745 660 M455 660 L745 660" stroke={RIM} strokeWidth="1.6" fill="none" />
          <path d="M480 660 L480 682 M520 660 L520 682 M560 660 L560 682 M640 660 L640 682 M680 660 L680 682 M720 660 L720 682" stroke={RIM} strokeWidth="1" opacity="0.6" />
        </g>

        {/* Drawworks */}
        <g data-part="drawworks" ref={register("drawworks")}>
          <rect x="648" y="634" width="72" height="48" rx="5" fill={BODY2} stroke={RIM} strokeWidth="1.8" />
          <circle cx="684" cy="658" r="17" fill="none" stroke={RIM} strokeWidth="2.4" />
          <circle cx="684" cy="658" r="6" fill="none" stroke={RIM} strokeWidth="1.6" />
          <path d="M720 646 L736 646 L736 682 L720 682" fill={BODY} stroke={RIM} strokeWidth="1.4" />
        </g>

        {/* Pipe deck with racked stands */}
        <g data-part="pipe-deck" ref={register("pipe-deck")}>
          <rect x="150" y="724" width="240" height="12" rx="2" fill={BODY} stroke={RIM} strokeWidth="1.5" />
          {[170, 187, 204, 221, 238, 255, 272, 289, 306, 323, 340, 357, 374].map((x) => (
            <path key={x} d={`M${x} 724 L${x} 668`} stroke={STEEL} strokeWidth="4" opacity="0.85" />
          ))}
          {/* Setback: stands racked beside the well centre on the floor */}
          {[530, 542, 554].map((x) => (
            <path key={x} d={`M${x} 682 L${x} 612`} stroke={STEEL} strokeWidth="3.4" opacity="0.9" />
          ))}
        </g>

        {/* Pipe deck crane */}
        <g data-part="pipe-crane" ref={register("pipe-crane")}>
          <rect x="48" y="756" width="54" height="28" rx="4" fill={BODY} stroke={RIM} strokeWidth="1.6" />
          <path d="M76 756 L152 648" stroke={RIM} strokeWidth="3.4" />
          <path d="M152 648 L152 680" stroke={RIM} strokeWidth="1.6" />
          <path d="M146 680 L158 680 L152 692 Z" fill={GOLD} opacity="0.9" />
          <circle cx="76" cy="748" r="7" fill="none" stroke={RIM} strokeWidth="1.6" />
        </g>

        {/* Doghouse & catwalk, front row */}
        <g data-part="doghouse" ref={register("doghouse")}>
          <rect x="950" y="730" width="88" height="56" rx="5" fill={BODY2} stroke={RIM} strokeWidth="1.8" />
          <rect x="964" y="742" width="22" height="16" rx="2" fill={GOLD} opacity="0.65" />
          <rect x="996" y="742" width="22" height="16" rx="2" fill={GOLD} opacity="0.45" />
          {/* Catwalk ramp up to the V-door */}
          <path d="M950 786 L756 692" stroke={RIM} strokeWidth="3" />
          <path d="M950 774 L760 684" stroke={RIM} strokeWidth="1.2" opacity="0.6" />
        </g>

        {/* Derrick: white lattice with a red mid band */}
        <g data-part="derrick" ref={register("derrick")}>
          <path d="M512 690 L588 128 L612 128 L688 690" fill="none" stroke={STEEL} strokeWidth="5" strokeLinejoin="round" />
          {Array.from({ length: 9 }, (_, i) => {
            const y0 = 690 - i * 62;
            const y1 = y0 - 62;
            const x0l = 512 + ((690 - y0) / 562) * 76;
            const x0r = 688 - ((690 - y0) / 562) * 76;
            const x1l = 512 + ((690 - y1) / 562) * 76;
            const x1r = 688 - ((690 - y1) / 562) * 76;
            return (
              <g key={i} stroke={STEEL} strokeWidth="1.8" opacity="0.9">
                <path d={`M${x0l} ${y0} L${x1r} ${y1} M${x0r} ${y0} L${x1l} ${y1}`} />
                <path d={`M${x0l} ${y0} L${x0r} ${y0}`} strokeWidth="1.4" />
              </g>
            );
          })}
          <path d="M548 380 L652 380 M546 400 L654 400" stroke={RED} strokeWidth="7" opacity="0.9" />
          <path d="M600 690 L600 140" stroke={RIM} strokeWidth="1.2" strokeDasharray="5 6" opacity="0.65" />
        </g>

        {/* Fingerboard */}
        <g data-part="fingerboard" ref={register("fingerboard")}>
          <rect x="606" y="330" width="86" height="9" rx="3" fill={BODY} stroke={RIM} strokeWidth="1.6" />
          {[616, 630, 644, 658, 672, 684].map((x) => (
            <path key={x} d={`M${x} 339 L${x} 352`} stroke={RIM} strokeWidth="1.6" />
          ))}
        </g>

        {/* Pipe handling arm */}
        <g data-part="pipe-handler" ref={register("pipe-handler")}>
          <path d="M586 452 L540 500" stroke={STEEL} strokeWidth="4.4" strokeLinecap="round" />
          <path d="M540 500 L574 522" stroke={STEEL} strokeWidth="3.4" strokeLinecap="round" />
          <circle cx="586" cy="452" r="6" fill={BODY} stroke={RIM} strokeWidth="1.6" />
          <circle cx="540" cy="500" r="4.4" fill={GOLD} opacity="0.9" />
        </g>

        {/* Traveling block & hook */}
        <g data-part="traveling-block" ref={register("traveling-block")}>
          <rect x="582" y="232" width="36" height="34" rx="4" fill={BODY} stroke={RIM} strokeWidth="2" />
          <path d="M590 240 L610 240 M590 248 L610 248 M590 256 L610 256" stroke={RIM} strokeWidth="1.4" />
          <path d="M600 266 L600 288" stroke={RIM} strokeWidth="2.6" />
          <path d="M592 288 Q600 302 608 288" fill="none" stroke={RIM} strokeWidth="2.6" strokeLinecap="round" />
        </g>

        {/* Top drive */}
        <g data-part="top-drive" ref={register("top-drive")}>
          <rect x="584" y="176" width="32" height="42" rx="6" fill={RED} stroke="#7e2f2b" strokeWidth="1.8" />
          <path d="M600 218 L600 232" stroke={RIM} strokeWidth="2.4" />
          <path d="M584 188 L616 188" stroke="#7e2f2b" strokeWidth="1.4" />
        </g>

        {/* Crown block */}
        <g data-part="crown-block" ref={register("crown-block")}>
          <path d="M576 128 L624 128 L618 104 L582 104 Z" fill={BODY} stroke={RIM} strokeWidth="2" />
          {[590, 600, 610].map((x) => (
            <circle key={x} cx={x} cy="116" r="4.6" fill="none" stroke={RIM} strokeWidth="1.4" />
          ))}
          <path d="M572 104 L628 104" stroke={GOLD} strokeWidth="2.4" opacity="0.9" />
        </g>

        {/* Floodlights: the film's final beat, glow on assembly complete */}
        <g data-part="__lights" ref={register("__lights")}>
          {[
            [556, 210], [644, 210], [548, 380], [652, 380], [540, 552], [660, 552],
          ].map(([x, y], i) => (
            <g key={i}>
              <circle cx={x} cy={y} r="8" fill={GOLD} opacity="0.14" />
              <circle cx={x} cy={y} r="2.4" fill="#ffd9a0" opacity="0.95" />
            </g>
          ))}
          <ellipse cx="600" cy="700" rx="170" ry="12" fill={GOLD} opacity="0.08" />
        </g>
      </svg>
    );
  },
);
