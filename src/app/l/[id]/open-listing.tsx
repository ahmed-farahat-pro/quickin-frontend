'use client'

// Runs the jump for /l/<id> as soon as it loads, and offers the same choices as buttons
// for browsers that only allow a jump after a tap.
import { useCallback, useEffect, useRef } from 'react'
import { appUrl, detectPlatform, openPlan, storeUrl, type StoreLinks } from '@/lib/app-links-core'

/** How long the app gets to take over before we assume it is not installed. */
const APP_WAIT_MS = 2000

interface Props {
  listingId: string
  stores: StoreLinks
  webPath: string
  labels: { open: string; getApp: string; website: string }
}

export default function OpenListing({ listingId, stores, webPath, labels }: Props) {
  const cancelWait = useRef<() => void>(() => {})
  const started = useRef(false)

  const go = useCallback((first: string, fallback: string | null) => {
    cancelWait.current()
    if (fallback) {
      const timer = window.setTimeout(() => {
        cancelWait.current()
        window.location.href = fallback
      }, APP_WAIT_MS)
      // Leaving the page, or an "Open in Quick In?" prompt, means the app answered.
      const cancel = () => {
        window.clearTimeout(timer)
        document.removeEventListener('visibilitychange', onHide)
        window.removeEventListener('pagehide', cancel)
        window.removeEventListener('blur', cancel)
      }
      const onHide = () => {
        if (document.hidden) cancel()
      }
      document.addEventListener('visibilitychange', onHide)
      window.addEventListener('pagehide', cancel)
      window.addEventListener('blur', cancel)
      cancelWait.current = cancel
    }
    window.location.href = first
  }, [])

  useEffect(() => {
    if (started.current) return
    started.current = true
    const plan = openPlan({
      userAgent: navigator.userAgent,
      maxTouchPoints: navigator.maxTouchPoints,
      listingId,
      stores,
      webUrl: webPath + window.location.search,
    })
    // Replace, so Back from the website does not land here and jump again.
    if (plan.first.startsWith('/')) window.location.replace(plan.first)
    else go(plan.first, plan.fallback)
  }, [go, listingId, stores, webPath])

  const platform = () => detectPlatform(navigator.userAgent, navigator.maxTouchPoints)
  const button = 'flex min-h-[48px] w-full items-center justify-center rounded-button px-5 text-[15px] font-semibold'

  return (
    <div className="mt-6 flex flex-col gap-3">
      <button
        type="button"
        className={`${button} bg-primary text-primary-foreground`}
        onClick={() => {
          const p = platform()
          go(appUrl(p, listingId, stores), storeUrl(p, stores) ?? webPath)
        }}
      >
        {labels.open}
      </button>
      <button
        type="button"
        className={`${button} border border-border text-foreground`}
        onClick={() => go(storeUrl(platform(), stores) ?? webPath, null)}
      >
        {labels.getApp}
      </button>
      <a href={webPath} className="py-2 text-[14px] text-muted-foreground underline">
        {labels.website}
      </a>
    </div>
  )
}
