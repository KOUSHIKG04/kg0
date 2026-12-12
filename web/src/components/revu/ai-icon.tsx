import { cn } from "@/lib/utils"

// "Unbothered lids" block doodle (Winkfold), used as the AI icon. The lids blink
// and the pupils drift; the motion stops when the user prefers reduced motion.
const CSS = `[data-wf-id="blocks/unbothered-lids"] .m-el{transform-box:fill-box;transform-origin:center}@media (prefers-reduced-motion:no-preference){[data-wf-id="blocks/unbothered-lids"][data-wf-motion="auto"] .e09-face{animation:e09-chill 4.3s ease-in-out infinite}[data-wf-id="blocks/unbothered-lids"][data-wf-motion="auto"] .e09-ll{animation:e09-lid-l 4.3s cubic-bezier(.77,0,.175,1) infinite}[data-wf-id="blocks/unbothered-lids"][data-wf-motion="auto"] .e09-lr{animation:e09-lid-r 4.3s cubic-bezier(.77,0,.175,1) infinite}[data-wf-id="blocks/unbothered-lids"][data-wf-motion="auto"] .e09-pl{animation:e09-drift 4.3s ease-in-out infinite}[data-wf-id="blocks/unbothered-lids"][data-wf-motion="auto"] .e09-pr{animation:e09-drift 4.3s ease-in-out infinite}@keyframes e09-chill{0%,100%{transform:translateY(0)}50%{transform:translateY(3px)}}@keyframes e09-lid-l{0%,34%,64%,100%{transform:translateY(0)}46%,52%{transform:translateY(36px)}}@keyframes e09-lid-r{0%,38%,68%,100%{transform:translateY(0)}50%,56%{transform:translateY(36px)}}@keyframes e09-drift{0%,100%{transform:translateX(0)}25%{transform:translateX(8px)}78%{transform:translateX(-8px)}}}`

export function AiIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 200 200"
      fill="none"
      aria-hidden="true"
      data-wf-id="blocks/unbothered-lids"
      data-wf-motion="auto"
      className={cn("size-4 shrink-0", className)}
    >
      <style>{CSS}</style>
      <rect width="200" height="200" rx="26" fill="#108DFB" />
      <g className="m-el e09-face">
        <path d="M 22 56 H 92 V 100 A 14 14 0 0 1 78 114 H 36 A 14 14 0 0 1 22 100 Z" fill="#FAFAFA" />
        <path className="m-el e09-pl" d="M 38 56 H 74 V 88 A 7 7 0 0 1 67 95 H 45 A 7 7 0 0 1 38 88 Z" fill="#1F1F1F" />
        <g className="m-el e09-ll">
          <rect x="18" y="16" width="78" height="34" fill="#108DFB" />
          <rect x="18" y="48" width="78" height="14" fill="#1F1F1F" />
        </g>
        <path d="M 108 74 H 178 V 118 A 14 14 0 0 1 164 132 H 122 A 14 14 0 0 1 108 118 Z" fill="#FAFAFA" />
        <path className="m-el e09-pr" d="M 129 74 H 157 V 102 A 6 6 0 0 1 151 108 H 135 A 6 6 0 0 1 129 102 Z" fill="#1F1F1F" />
        <g className="m-el e09-lr">
          <rect x="104" y="34" width="78" height="34" fill="#108DFB" />
          <rect x="104" y="66" width="78" height="14" fill="#1F1F1F" />
        </g>
        <rect x="52" y="156" width="52" height="12" fill="#1F1F1F" />
      </g>
    </svg>
  )
}
