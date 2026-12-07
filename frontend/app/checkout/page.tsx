// SPDX-License-Identifier: MIT
import { Suspense } from 'react'
import CheckoutClient from './checkout-client'

export default function CheckoutPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-2xl py-24 text-center text-sm text-muted-foreground">加载支付页面…</div>}>
      <CheckoutClient />
    </Suspense>
  )
}
