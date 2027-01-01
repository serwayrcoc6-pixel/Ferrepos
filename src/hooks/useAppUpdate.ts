import { useSyncExternalStore } from 'react'
import { appUpdateState, subscribeAppUpdate } from '../lib/appUpdate'

export function useAppUpdate() {
  return useSyncExternalStore(subscribeAppUpdate, appUpdateState, appUpdateState)
}
