"use client"

import * as React from "react"

import { Button } from "@/components/ui/button"
import { Button as KgButton } from "@/components/ui/kgcraft-button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

type ConfirmOptions = { title: string; description: string; confirmLabel: string; destructive?: boolean }
type Pending = ConfirmOptions & { resolve: (ok: boolean) => void }

// Promise-based confirm built on the Dialog component: `if (await confirm({...})) ...`
export function useConfirm() {
  const [pending, setPending] = React.useState<Pending | null>(null)

  const confirm = React.useCallback(
    (opts: ConfirmOptions) => new Promise<boolean>((resolve) => setPending({ ...opts, resolve })),
    []
  )

  const close = (ok: boolean) => {
    pending?.resolve(ok)
    setPending(null)
  }

  const dialog = (
    <Dialog open={Boolean(pending)} onOpenChange={(open) => { if (!open) close(false) }}>
      <DialogContent className="sm:max-w-sm" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{pending?.title}</DialogTitle>
          <DialogDescription>{pending?.description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <KgButton variant="outline" size="sm" onClick={() => close(false)}>Cancel</KgButton>
          {pending?.destructive ? (
            <Button variant="destructive" onClick={() => close(true)} autoFocus>
              {pending?.confirmLabel}
            </Button>
          ) : (
            <KgButton size="sm" onClick={() => close(true)} autoFocus>
              {pending?.confirmLabel}
            </KgButton>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )

  return { confirm, dialog }
}
