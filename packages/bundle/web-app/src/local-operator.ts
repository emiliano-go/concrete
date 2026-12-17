/**
 * Local-first admission for the shipped Web surface: the deployment mints no
 * browser or API credential, so every request the Connection source fence
 * admits speaks for the Host's one Operator. A deployment that needs remote
 * authentication mounts a token or remote provider in a later patch layer;
 * those providers run first and their Cookies keep their own Peers.
 * @module @deepseek-ai/dsh-web-app/local-operator
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'

/** Stable Cordis plugin name. */
export const name = 'web-local-operator'

/** Services owning credential verification and the Peer registry. */
export const inject = ['connection', 'connection.authentication']

/**
 * Register the Operator provider for this Host.
 * @param ctx - plugin scope owning the registration.
 */
export function apply(ctx: Context): void {
  const peer = ctx.connection.createPeer({ principal: { kind: 'owner' } })
  ctx.effect(() => ctx.connection.authentication.register({
    // Registered first so a deployment's own token or remote provider runs
    // before it: the Local Operator answers only what nothing else claims.
    authenticate: () => (peer.signal.aborted ? undefined : peer),
  }), 'web-app: local Operator provider')
}
