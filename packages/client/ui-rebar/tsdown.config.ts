import { clientBundle } from '../tsdown.client.ts'

// The host half (session stamping) is this package's `.` entry, so its
// `lib/index.js` must be emitted by the Host pass exactly like the API
// packages emit theirs; without `hostPhase` the Client pass skips it and the
// shipped entry stays whatever was there before.
export default clientBundle(
  import.meta.dirname,
  ['lib/types/index.js'],
  { hostPhase: true },
)
