import * as React from "react"
import { themeIcons } from "seti-icons"

import { cn } from "@/lib/utils"

// Seti file icons, as in VS Code's default icon theme. Colors come from CSS
// variables so they follow the light and dark themes.
const getIcon = themeIcons({
  blue: "var(--seti-blue)",
  grey: "var(--seti-grey)",
  "grey-light": "var(--seti-grey-light)",
  green: "var(--seti-green)",
  orange: "var(--seti-orange)",
  pink: "var(--seti-pink)",
  purple: "var(--seti-purple)",
  red: "var(--seti-red)",
  white: "var(--seti-white)",
  yellow: "var(--seti-yellow)",
  ignore: "var(--seti-ignore)",
})

const cache = new Map<string, { svg: string; color: string }>()

export function FileIcon({ name, className }: { name: string; className?: string }) {
  let icon = cache.get(name)
  if (!icon) {
    icon = getIcon(name)
    cache.set(name, icon)
  }
  return (
    <span
      aria-hidden="true"
      className={cn("seti-icon", className)}
      style={{ color: icon.color }}
      // SVG markup comes from the bundled seti-icons package, not from user input.
      dangerouslySetInnerHTML={{ __html: icon.svg }}
    />
  )
}
