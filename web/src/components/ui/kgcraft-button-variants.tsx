import { cva } from "class-variance-authority";

// Every variant shares the same glossy design and takes its colours from the
// standard shadcn theme tokens (primary, secondary, background, border…), so it
// follows whatever theme the app uses.
//
// Design spec:
//   Stroke  #FFFFFF, linear 40% → 0, inside, 1px
//   1. Drop shadow  #000 20%, Y 3, blur 6
//   2. Inner shadow #FFF 24%, blur 6, spread 2
//   3. Drop shadow  fill colour 100%, spread 1   (ring-1 in the variant colour)
const glossy =
  "relative isolate overflow-hidden rounded-md text-shadow-none " +
  "shadow-[0_3px_6px_rgba(0,0,0,0.2)] active:shadow-[0_1px_3px_rgba(0,0,0,0.2)] inset-shadow-[0_0_6px_2px_rgba(255,255,255,0.24)] ring-1 " +
  "transition-[background-color,box-shadow,scale] duration-150 " +
  "before:pointer-events-none before:absolute before:inset-0 before:z-10 before:rounded-[inherit] before:p-px before:content-[''] " +
  "before:bg-[linear-gradient(180deg,rgba(255,255,255,0.4),rgba(255,255,255,0))] " +
  "before:[mask:linear-gradient(#000_0_0)_content-box_exclude,linear-gradient(#000_0_0)]";

// In dark mode primary is white, so the white stroke/glow would be invisible:
// mirror the design in black there (stroke #000 40% → 0, inner shadow #000 24%).
const primaryBase =
  "bg-kgcraft-primary text-kgcraft-primary-foreground ring-kgcraft-primary " +
  "in-[.dark]:inset-shadow-[0_0_4px_1px_rgba(0,0,0,0.06)] " +
  "in-[.dark]:before:bg-[linear-gradient(180deg,rgba(255,255,255,0.5),rgba(255,255,255,0))] " +
  "in-[.dark]:after:bg-black/10";
const primary = `${primaryBase} hover:bg-kgcraft-primary/90`;
// Gray: #27272a (zinc-800) with a white label, in light and dark mode.
const secondaryBase = "bg-[#27272a] text-white ring-[#27272a]";
const secondary = `${secondaryBase} hover:bg-[#27272a]/90`;

// Shine that sweeps across on hover (the "brisk" variants). Clipped by
// overflow-hidden; no backdrop-filter, which Chrome does not clip to rounded corners.
const shine =
  "after:pointer-events-none after:absolute after:-top-5 after:-left-3 after:h-[100px] after:w-[40px] after:-translate-x-20 after:rotate-10 after:bg-white/25 after:content-[''] after:[mask-image:linear-gradient(to_right,transparent,black_40%,black_60%,transparent)] after:transition-transform hover:after:translate-x-[350%]";

export const buttonVariants = cva(
  `${glossy} inline-flex cursor-pointer items-center justify-center text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:scale-98 disabled:pointer-events-none disabled:opacity-50`,
  {
    variants: {
      variant: {
        primary,
        secondary,
        outline:
          "bg-kgcraft-background text-kgcraft-foreground ring-kgcraft-border hover:bg-kgcraft-accent hover:text-kgcraft-accent-foreground",
        // Shine sweep on hover, but no hover colour change.
        briskPrimary: `${primaryBase} ${shine} after:duration-750`,
        briskSecondary: `${secondaryBase} ${shine} after:duration-1050`,
        glossy: primary,
      },
      size: {
        sm: "h-8 px-2",
        md: "h-10 px-3 py-2",
        lg: "h-11 px-5",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  },
);
