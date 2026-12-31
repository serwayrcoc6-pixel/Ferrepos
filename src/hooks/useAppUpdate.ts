import { useSyncExternalStore } from 'react'
import { appUpdateReady, subscribeAppUpdate } from '../lib/appUpdate'

export function useAppUpdate() {
  return useSyncExternalStore(subscribeAppUpdate, appUpdateReady, () => false)
}
